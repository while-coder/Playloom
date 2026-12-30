export function commandDisplay(command:string){
 const match=command.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))\s+((?:-(?:NoLogo|NoProfile|NonInteractive|ExecutionPolicy\s+\w+)\s+)*-(?:Command|\w*c))\s+([\s\S]+)$/i)
 const name=(match?.[1]||match?.[2]||match?.[3]||'').split(/[\\/]/).pop()!.replace(/\.exe$/i,'')
 const shell=/^(pwsh|powershell)$/i.test(name)?'PowerShell':/^(bash|zsh|sh)$/i.test(name)?name:''
 let script=shell && match ? match[5] : command
 if(shell && script.startsWith("'") && script.endsWith("'"))script=script.slice(1,-1).replaceAll("'\\''","'").replaceAll("'\"'\"'","'")
 else if(shell && script.startsWith('"') && script.endsWith('"'))script=script.slice(1,-1).replace(/\\(["\\$])/g,'$1')
 const lines=script.split(/\r\n?|\n/)
 return {shell,script,count:lines.length,first:lines.find(line=>line.trim())?.trim() || command}
}
