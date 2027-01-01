import { useRemoteBridge } from '../hooks/useRemoteBridge'

export function RemoteBridgePanel() {
  const { status, error, login, logout } = useRemoteBridge()

  if (status === null && !error) {
    return <p role="status">Checking remote connection…</p>
  }

  if (error) {
    return (
      <div role="alert">
        <p>Could not reach the HeyHue server: {error}</p>
        <p>Make sure it's running (`npm start` in server/).</p>
      </div>
    )
  }

  if (status?.connected) {
    return (
      <div>
        <p>Connected to remote bridge as user:</p>
        <p>
          <code>{status.username}</code>
        </p>
        <button type="button" onClick={logout}>
          Disconnect
        </button>
      </div>
    )
  }

  return (
    <div>
      <h2>Connect via Hue Cloud</h2>
      <p>
        Log in with your Philips Hue account to access a bridge that isn't on your local network.
      </p>
      <button type="button" onClick={login}>
        Connect via Hue Cloud
      </button>
    </div>
  )
}
