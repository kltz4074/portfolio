// Public repository identity shared by the admin links and the bundled Worker.
import {repositoryName} from './target.js'
export {repositoryName}
export const repositorySlug='kltz4074/'+repositoryName
const github='https://github.com/'+repositorySlug
export const commitLink=revision=>github+'/commit/'+revision
export const runLink=id=>github+'/actions/runs/'+id
export const deploymentKey='cms:lastCommit:'+repositorySlug+':main'
