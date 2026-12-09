// The gate between the store window and the native shell (development plan §3.7).
//
// The shell loads this page in a sandboxed frame, apart from the store window. A call that the
// store window makes to the shell reaches the shell only through the hook below, so this is
// the one place that decides which calls go on. The store window runs downloaded app code in
// its own origin, and that code can make calls too: only the commands listed here go on.
//
// The list is kept equal to the commands the shell declares in src/lib.rs.

const ALLOWED_COMMANDS = ['ping']

window.__TAURI_ISOLATION_HOOK__ = (data) => {
  if (data && ALLOWED_COMMANDS.includes(data.cmd)) return data
  console.error('A call to the shell was refused:', data && data.cmd)
  // Refused calls are left without an answer.
  return new Promise(() => {})
}

// Tell the store window once what this frame is. It has no other way to see this frame, and
// the check of the isolation pattern needs these facts when a call does not get through
// (src/boot/diagnostics.ts).
window.parent.postMessage(
  {
    slxIsolationProbe: {
      address: location.href,
      secureContext: window.isSecureContext,
      subtle: typeof window.crypto === 'object' ? typeof window.crypto.subtle : 'no crypto object',
    },
  },
  '*',
)
