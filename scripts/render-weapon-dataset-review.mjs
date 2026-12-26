import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateDataset } from './validate-weapon-dataset.mjs';

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const localImageUrl = path => path.split(/[\\/]/).map(encodeURIComponent).join('/');

function renderCards(images) {
  return images.map(image => {
    const path = localImageUrl(image.path);
    const boxes = image.objects.map(box => `<div class="box" style="left:${box.x * 100}%;top:${box.y * 100}%;width:${box.width * 100}%;height:${box.height * 100}%"><span>${escapeHtml(box.classId)}</span></div>`).join('');
    return `<article class="card" data-split="${escapeHtml(image.split)}"><div class="image"><img src="${path}" alt="Dataset frame ${escapeHtml(image.id)}" loading="lazy">${boxes}</div><div class="meta"><strong>${escapeHtml(image.id)}</strong><span>${escapeHtml(image.split)}</span><span>session: ${escapeHtml(image.sessionId)}</span><span>environment: ${escapeHtml(image.environmentId)}</span><span>${image.objects.length} annotation${image.objects.length === 1 ? '' : 's'}</span></div></article>`;
  }).join('\n');
}

export async function renderReview(manifestPath, outputPath) {
  const absoluteManifest = await realpath(resolve(manifestPath));
  const root = dirname(absoluteManifest);
  const absoluteOutput = resolve(outputPath ?? resolve(root, 'dataset-review.html'));
  const outputRelative = relative(root, absoluteOutput);
  if (!outputRelative || outputRelative === '..' || outputRelative.startsWith(`..${sep}`) || isAbsolute(outputRelative)) {
    throw new Error('Review report must be created inside the dataset directory.');
  }
  const outputDirectory = await realpath(dirname(absoluteOutput));
  const directoryRelative = relative(root, outputDirectory);
  if (directoryRelative === '..' || directoryRelative.startsWith(`..${sep}`) || isAbsolute(directoryRelative)) {
    throw new Error('Review report directory escapes the dataset directory.');
  }
  const report = await validateDataset(absoluteManifest);
  if (!report.ok) throw new Error(`Dataset validation failed:\n${report.errors.join('\n')}`);
  const manifest = JSON.parse(await readFile(absoluteManifest, 'utf8'));
  const cards = renderCards(manifest.images);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';"><title>Weapon dataset review — ${escapeHtml(manifest.version)}</title>
<style>body{margin:0;background:#11151b;color:#e8edf2;font:15px system-ui,sans-serif}header{position:sticky;top:0;z-index:2;padding:14px 20px;background:#1a222b;border-bottom:1px solid #39434e}h1{font-size:19px;margin:0 0 8px}label{margin-right:14px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));gap:14px;padding:16px}.card{min-width:0;background:#1a222b;border:1px solid #39434e;border-radius:8px;overflow:hidden}.image{position:relative;background:#080a0d;line-height:0}.image img{display:block;width:100%;max-height:65vh;object-fit:contain}.box{position:absolute;border:2px solid #30e6aa;box-sizing:border-box}.box span{position:absolute;left:-2px;top:-22px;padding:3px 6px;background:#30e6aa;color:#07120e;font-size:12px;font-weight:700;line-height:16px;white-space:nowrap}.meta{display:flex;flex-wrap:wrap;gap:6px 12px;padding:10px;font-size:12px;color:#c1cbd4}.meta strong{color:#fff}.empty{padding:20px;color:#aab6c0}</style></head><body><header><h1>Weapon dataset review · ${escapeHtml(manifest.version)}</h1><label>Split <select id="split"><option value="all">All</option><option>train</option><option>validation</option><option>test</option></select></label><span>${manifest.images.length} validated images · local files only</span></header><main class="grid" id="grid">${cards}</main><p class="empty" id="empty" hidden>No frames in this split.</p><script>const select=document.querySelector('#split'),cards=[...document.querySelectorAll('.card')],empty=document.querySelector('#empty');select.addEventListener('change',()=>{let shown=0;for(const card of cards){const visible=select.value==='all'||card.dataset.split===select.value;card.hidden=!visible;if(visible)shown++}empty.hidden=shown!==0});</script></body></html>`;
  await writeFile(absoluteOutput, html, { flag: 'wx' });
  return absoluteOutput;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length < 3 || process.argv.length > 4) {
    console.error('Usage: node scripts/render-weapon-dataset-review.mjs <manifest.json> [output.html]');
    process.exitCode = 2;
  } else {
    try { console.log(await renderReview(process.argv[2], process.argv[3])); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
