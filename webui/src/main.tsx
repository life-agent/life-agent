import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Feishu-style unified interface for single and group chat
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
