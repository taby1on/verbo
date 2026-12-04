export async function readAgentProject(fragment: string): Promise<File> {
  if (!window.isSecureContext) throw Error("Open the project in a secure Verbo editor.");
  const match = /^#verbo-open=(\d{1,5})\.([0-9a-f]{64})$/.exec(fragment);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) throw Error("Invalid project link.");
  const failure = "Allow access to the local project in your browser, or request a new project link.";
  const response = await fetch("http://127.0.0.1:" + match[1] + "/project", {
    method:"POST", headers:{Authorization:"Bearer "+match[2]}, credentials:"omit",
    redirect:"error", cache:"no-store", referrerPolicy:"no-referrer",
  }).catch(()=>{throw Error(failure);});
  if (!response.ok) throw Error(failure);
  return new File([await response.blob()], "project.verb", {type:"application/vnd.verbo.project"});
}
