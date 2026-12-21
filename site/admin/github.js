// Public repository identity shared by the admin links and the bundled Worker.
export const repositoryName='portfolio'
export const repositorySlug='kltz4074/'+repositoryName
const github='https://github.com/'+repositorySlug
export const commitLink=revision=>github+'/commit/'+revision
export const runLink=id=>github+'/actions/runs/'+id
export const deploymentKey='cms:lastCommit:'+repositorySlug+':main'
