import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// StrictMode removed. React 18's dev-only double-mount behavior (mount →
// unmount → mount, to catch effects that don't clean up) doesn't play
// well with react-webcam: the camera hardware doesn't always finish
// releasing from the first mount before the second mount tries to
// reacquire it, and Chrome's getUserMedia just times out —
// "AbortError: Timeout starting video source". Confirmed via console:
// "Graph successfully started running" was firing 4x within under a
// second, the signature of this exact double-mount.
// This only ever affected local dev (`npm run dev`) — StrictMode's
// double-invoke is stripped entirely from production builds, so this
// never happened in what actually ships/runs at the live event. Removed
// here purely to unblock local testing.
createRoot(document.getElementById('root')).render(
  <App />,
)