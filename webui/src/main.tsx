import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Phase 2: Use RoomApp for room-based multi-agent chat
import App from './RoomApp'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
