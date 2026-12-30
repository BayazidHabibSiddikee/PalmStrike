import {defineConfig} from 'vite';
if(!process.env.RIG_WEB_OUTPUT)throw new Error('Set RIG_WEB_OUTPUT to private export output camera directory');
export default defineConfig({base:'/camera/',build:{outDir:process.env.RIG_WEB_OUTPUT,emptyOutDir:true,
 lib:{entry:{camera:'src/camera-button.ts',online:'src/online-button.ts'},formats:['es']},
 rollupOptions:{output:{entryFileNames:'[name].js',chunkFileNames:'[name]-[hash].js'}},minify:true}});
