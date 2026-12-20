import React from 'react'
import ReactDOM from 'react-dom/client'
import { Remesh } from 'remesh'
import { RemeshRoot } from 'remesh-react'
import App from './App'
import {
  BrowserSyncStorageImpl,
  BrowserLocalStorageImpl,
  LocalStorageImpl,
  UserInfoStorageImpl
} from '@/domain/impls/Storage'
import '@/assets/styles/tailwind.css'

import { ToastImpl } from '@/domain/impls/Toast'
import { configurePlatform } from '@/platform'
import { createTrustedExtensionPlatform } from '@/platform/extension'

configurePlatform(createTrustedExtensionPlatform())

const store = Remesh.store({
  externs: [BrowserSyncStorageImpl, BrowserLocalStorageImpl, LocalStorageImpl, UserInfoStorageImpl, ToastImpl]
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RemeshRoot store={store}>
      <App />
    </RemeshRoot>
  </React.StrictMode>
)
