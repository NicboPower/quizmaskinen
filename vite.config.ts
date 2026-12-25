import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const version = Date.now().toString(36)

export default defineConfig(({ command }) => ({
  // Relativ bas: sidan fungerar oavsett vilken adress GitHub Pages ger den.
  base: './',
  // Tom i utvecklingsläge, där Vite själv uppdaterar sidan.
  define: { __VERSION__: JSON.stringify(command === 'build' ? version : '') },
  plugins: [
    react(),
    {
      // Öppna skärmar jämför med den här filen för att märka att en ny version är publicerad.
      name: 'version',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
  ],
}))
