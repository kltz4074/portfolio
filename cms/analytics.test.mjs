import test from 'node:test'
import assert from 'node:assert/strict'
import {range,combine,daily} from '../site/admin/charts.js'
import {analytics} from '../worker/analytics.ts'

test('previous calendar month handles leap day and January; custom end inclusive',()=>{
  assert.deepEqual(range('month',Date.UTC(2028,2,14)),{start:'2028-02-01T00:00:00.000Z',end:'2028-03-01T00:00:00.000Z'})
  assert.equal(range('month',Date.UTC(2027,0,4)).start,'2026-12-01T00:00:00.000Z')
  assert.equal(range('custom',Date.UTC(2027,0,4),'2027-01-02','2027-01-02').end,'2027-01-03T00:00:00.000Z')
  assert.throws(()=>range('custom',Date.UTC(2027,0,4),'',''))
})

test('retained history pages meet without overlap; daily aggregation includes quiet dates',async t=>{
  const now=Date.UTC(2027,3,3,12)
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const {query,variables}=JSON.parse(options.body)
    const dim=query.match(/dimensions\{(\w+)\}/)?.[1]
    if(variables.filter)assert.equal(variables.filter.requestPath_notlike,'/admin%')
    const account=query.includes('settings')?{settings:{rumPageloadEventsAdaptiveGroups:{notOlderThan:864000,maxDuration:604800}}}:
      {rows:[{count:3,sum:{visits:2},dimensions:{[dim]:dim==='date'?'2027-03-27':'A'}}]}
    return Response.json({data:{viewer:{accounts:[account]}}})
  })
  const read=end=>analytics({ACCOUNT_TAG:'test',SITE_TAG:'test',ANALYTICS_TOKEN:'test'},new URLSearchParams({period:'all',end}))
  const recent=await read(new Date(now).toISOString())
  assert.equal(recent.earlier,true)
  const older=await read(recent.start)
  assert.equal(older.end,recent.start)
  assert.equal(older.earlier,false)
  assert.equal(older.truncated,true)
  const data=combine(recent,older)
  assert.equal(data.total.views,6)
  assert.equal(data.groups.deviceType[0].visits,4)
  const days=daily(data,'views')
  assert.equal(days.length,11)
  assert.equal(days[0].value,0)
  assert.equal(days.find(p=>p.name==='2027-03-27').value,6)
  older.total.visits=null
  older.groups.date=null
  assert.equal(combine(recent,older).total.visits,null)
  assert.equal(combine(recent,older).groups.date,null)
})
