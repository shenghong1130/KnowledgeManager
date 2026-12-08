import {mkdir,copyFile} from 'node:fs/promises';
// Ship the official self-contained browser bundle locally. No CDN or runtime package fetches.
await mkdir(new URL('../public/vendor/',import.meta.url),{recursive:true});
await copyFile(new URL('../node_modules/mermaid/dist/mermaid.min.js',import.meta.url),new URL('../public/vendor/mermaid.min.js',import.meta.url));
