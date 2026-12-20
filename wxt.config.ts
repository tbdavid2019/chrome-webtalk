import path from 'node:path'
import { defineConfig } from 'wxt'
import react from '@vitejs/plugin-react'
import { name, displayName, homepage, version } from './package.json'
import { reactSvg } from './vite.react-svg'

export default defineConfig({
  srcDir: path.resolve('src'),
  publicDir: path.resolve('src/public'),
  outDir: 'output',
  imports: false,
  entrypointsDir: 'app',
  webExt: {
    startUrls: ['https://david888.com/']
  },
  manifest: ({ browser }) => {
    const common = {
      name: displayName,
      version,
      permissions: ['storage', 'notifications', 'tabs'],
      homepage_url: homepage,
      icons: {
        '16': 'logo.png',
        '32': 'logo.png',
        '48': 'logo.png',
        '128': 'logo.png'
      },
      action: {},
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'self'; style-src 'self' 'unsafe-inline';"
      },
      web_accessible_resources: [
        {
          resources: ['fonts/*.woff2'],
          use_dynamic_url: true,
          matches: ['https://*/*']
        }
      ]
    }
    if (browser === 'firefox') {
      return {
        ...common,
        browser_specific_settings: {
          gecko: {
            id: 'cto@david888.com'
          }
        }
      }
    }
    return common
  },

  vite: (env: any) => ({
    define: {
      __DEV__: env.mode === 'development',
      __NAME__: JSON.stringify(name)
    },
    plugins: [react(), reactSvg()]
  })
})
