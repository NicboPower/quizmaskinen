import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relativ bas: sidan fungerar oavsett vilken adress GitHub Pages ger den.
export default defineConfig({ base: './', plugins: [react()] })
