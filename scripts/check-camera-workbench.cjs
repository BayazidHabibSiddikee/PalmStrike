// CI installs Playwright outside the application dependency tree.
const { chromium } = require('playwright');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function check() {
  const directory = await mkdtemp(join(tmpdir(), 'palmstrike-workbench-'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript((captureDownloads) => {
      if(captureDownloads){
        window.__downloadCaptures=[];
        const captureAnchor=anchor=>{
          const filename=anchor.download,href=anchor.href;
          fetch(href).then(response=>response.arrayBuffer()).then(buffer=>{
            const bytes=new Uint8Array(buffer);let binary='';
            for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
            window.__downloadCaptures.push({filename,base64:btoa(binary)});
          }).catch(error=>window.__downloadCaptures.push({filename,error:String(error)}));
        };
        const nativeAnchorClick=HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click=function(){
          if(this.hasAttribute('download')){captureAnchor(this);return;}
          return nativeAnchorClick.call(this);
        };
        document.addEventListener('click',event=>{
          const anchor=event.target instanceof Element?event.target.closest('a[download]'):null;
          if(!(anchor instanceof HTMLAnchorElement))return;
          event.preventDefault();event.stopImmediatePropagation();
          captureAnchor(anchor);
        },true);
      }
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
        const ctx = canvas.getContext('2d');let markerX=90,markerY=25,boardX=20,boardY=35,showBoard=false;
        const image = new Image(), second = new Image(); image.src='/pose-marker-chevalier.svg';second.src='/pose-marker-soulsucker.svg';let both=false;
        window.__setPoseMarker = name => { both=name==='both'||name==='duplicates';image.src='/pose-marker-' + (both?'chevalier':name) + '.svg';second.src='/pose-marker-' + (name==='duplicates'?'chevalier':'soulsucker') + '.svg'; };
        window.__setCapturePose = index => { markerX=20+(index%4)*70;markerY=15+Math.floor(index/4)*80;boardX=8+(index%3)*20;boardY=8+Math.floor(index/3)*22; };
        window.__setChessboard = enabled => { showBoard=enabled; };
        await Promise.all([image.decode(),second.decode()]);
        setInterval(() => { ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 320, 240); if(showBoard){for(let row=0;row<7;row++)for(let col=0;col<10;col++){ctx.fillStyle=(row+col)%2?'#fff':'#111';ctx.fillRect(boardX+col*24,boardY+row*24,24,24);}}else if(image.complete && image.naturalWidth){if(both){ctx.drawImage(image,20,60,100,110);if(second.complete && second.naturalWidth)ctx.drawImage(second,200,60,100,110);}else ctx.drawImage(image,markerX,markerY,140,154);} }, 50);
        const stream=canvas.captureStream(20), track=stream.getVideoTracks()[0], settings=track.getSettings.bind(track);
        track.getSettings=()=>({...settings(),deviceId:'synthetic-camera'});
        return stream;
      };
    },process.env.PALMSTRIKE_CAPTURE_DOWNLOADS_IN_PAGE==='1');
    if(process.env.PALMSTRIKE_CAPTURE_DOWNLOADS_IN_PAGE==='1'){
      let nextDownload=0;
      const playwrightWaitForEvent=page.waitForEvent.bind(page);
      page.waitForEvent=(event,...args)=>{
        if(event!=='download')return playwrightWaitForEvent(event,...args);
        const index=nextDownload++;
        return page.waitForFunction(i=>window.__downloadCaptures?.length>i,index,{timeout:30000}).catch(async error=>{
          const diagnostic=await page.evaluate(()=>({captures:window.__downloadCaptures,links:[...document.querySelectorAll('a[download]')].map(anchor=>({href:anchor.href,download:anchor.download}))}));
          throw new Error(`${error.message}; in-page download capture: ${JSON.stringify(diagnostic)}`);
        }).then(async()=>{
          const captured=await page.evaluate(i=>window.__downloadCaptures[i],index);
          if(captured.error)throw new Error(`Browser could not materialize ${captured.filename}: ${captured.error}`);
          return {suggestedFilename:()=>captured.filename,saveAs:async destination=>writeFile(destination,Buffer.from(captured.base64,'base64'))};
        });
      };
    }
    await page.goto((process.env.PALMSTRIKE_TEST_URL || 'http://127.0.0.1:4173') + '/camera-workbench.html');
    await page.click('#camera');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').frames >= 3);
    await page.locator('#tracking-benchmark summary').click();
    const trackingFixture={name:'tracking-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,frames:[
      {timestampMs:0,sourceFrameIndex:1,expected:[{id:'left-marker',x:0.2,y:0.5}],detections:[{trackId:2,x:0.2,y:0.5}],processingMs:4},
      {timestampMs:33,sourceFrameIndex:3,expected:[{id:'left-marker',x:0.22,y:0.5}],detections:[{trackId:5,x:0.22,y:0.5}],processingMs:5},
    ]}))};
    await page.setInputFiles('#tracking-benchmark-file',trackingFixture);
    await page.click('#tracking-benchmark-run');
    await page.waitForFunction(()=>document.querySelector('#tracking-benchmark-status').textContent.includes('track-ID switches 1') && document.querySelector('#tracking-benchmark-status').textContent.includes('source-index gaps 1'));
    const trackingDownload=page.waitForEvent('download');await page.click('#tracking-benchmark-export');
    const trackingPath=join(directory,'tracking-benchmark.json');await (await trackingDownload).saveAs(trackingPath);
    const trackingResult=JSON.parse(await readFile(trackingPath,'utf8'));
    if(trackingResult.identitySwitches!==1||trackingResult.sourceFrameGaps!==1)throw new Error('Annotated replay benchmark export was incorrect');
    await page.locator('summary').filter({hasText:'Manual calibrated pose diagnostic'}).click();
    await page.locator('#calibration-wizard summary').click();
    const calibration={ name: 'calibration.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({width:320,height:240,fx:300,fy:300,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0})) };
    await page.setInputFiles('#calibration', calibration);
    await page.evaluate(()=>window.__setChessboard(true));
    await page.click('#wizard-start');
    try { await page.waitForFunction(() => document.querySelector('#chess-status').textContent.includes('Found 54 subpixel corners'), null, { timeout: 30000 }); }
    catch { throw new Error('Checkerboard WASM did not detect fixture: ' + await page.locator('#chess-status').textContent()); }
    await page.waitForFunction(() => document.querySelector('#chess-status').textContent.includes('calibrated pose') && document.querySelector('#chess-status').textContent.includes('reprojection'), null, { timeout: 30000 });
    await page.waitForFunction(() => {const pose=JSON.parse(document.querySelector('#metrics').textContent || '{}').checkerboardDetection?.pose;return pose && pose.pose.translation[2]>0 && pose.pose.reprojectionErrorPx<3;});
    await page.waitForFunction(() => document.querySelector('#chess-status').textContent.includes('stable'), null, { timeout: 30000 });
    const automaticDownload=page.waitForEvent('download');
    await page.check('#auto-capture');
    const automaticFrame=await automaticDownload;
    if(process.env.PALMSTRIKE_PROFILE_SMOKE_ONLY!=='1'){
      const automaticPath=join(directory,'checkerboard-auto.png');await automaticFrame.saveAs(automaticPath);
    }
    const autoMatch=automaticFrame.suggestedFilename().match(/^palmstrike-checkerboard-([a-z0-9]+)-01\.png$/);
    if(!autoMatch || !(await page.locator('#wizard-count').textContent()).includes('1 of 9'))throw new Error('Stable auto capture did not save exactly the first checkerboard view');
    await page.waitForFunction(() => document.querySelector('#chess-status').textContent.includes('waiting for a distinct calibrated board pose'), null, { timeout: 10000 });
    if(!(await page.locator('#wizard-count').textContent()).includes('1 of 9'))throw new Error('Auto capture accepted a repeated calibrated board pose');
    await page.uncheck('#auto-capture');
    let sessionId=autoMatch[1];
    for(let i=1;i<9;i++){
      await page.check('#board-quality');
      if(i===1){
        await page.click('#capture-calibration');
        if(!(await page.locator('#capture-status').textContent()).includes('too similar'))throw new Error('Repeated calibration frame was not rejected');
      }
      await page.evaluate(index=>window.__setCapturePose(index),i);
      await page.waitForTimeout(260);
      if(i>0)await page.check('#quality-override');
      const capturePending=page.waitForEvent('download');await page.click('#capture-calibration');
      const capture=await capturePending;
      const match=capture.suggestedFilename().match(/^palmstrike-checkerboard-([a-z0-9]+)-(\d{2})\.png$/);
      if(!match || match[2]!==String(i+1).padStart(2,'0') || (sessionId && sessionId!==match[1]))throw new Error('Unexpected guided calibration filename');
      sessionId=match[1];
      if(process.env.PALMSTRIKE_PROFILE_SMOKE_ONLY!=='1'){
        const capturePath=join(directory,`checkerboard-${i+1}.png`);await capture.saveAs(capturePath);
        const captured=await readFile(capturePath);
        if(captured.readUInt32BE(16)!==320 || captured.readUInt32BE(20)!==240)throw new Error('Calibration frame resolution changed');
      }
    }
    const calibrationCommand=await page.locator('#wizard-command').inputValue();
    if(!calibrationCommand.includes('--cols 9 --rows 6 --square-mm 25') || !calibrationCommand.includes(`palmstrike-checkerboard-${sessionId}-*.png`))throw new Error('Calibration command missing board settings or unique session filter');
    if(!(await page.locator('#wizard-step').textContent()).includes('insufficient in distance/scale, tilt/perspective'))throw new Error('Wizard failed to flag missing calibration view diversity');
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').calibrationViews?.length===9);
    const calibratedViews=await page.evaluate(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}'));
    if(calibratedViews.calibrationViews?.length!==9 || calibratedViews.calibrationViews.some(view=>!view.pose) ||
      !calibratedViews.calibrationViewDiversity || calibratedViews.calibrationViewDiversity.hasDistanceSpread!==false)
      throw new Error('Wizard did not use nine valid metric checkerboard poses to assess diversity: '+JSON.stringify({views:calibratedViews.calibrationViews?.map(view=>({pose:!!view.pose,z:view.pose?.translation?.[2]})),diversity:calibratedViews.calibrationViewDiversity}));
    await page.evaluate(()=>{window.__setChessboard(false);window.__setCapturePose(0);});await page.waitForTimeout(250);
    await page.check('#square-marker');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').squareMarker?.weaponId === 'chevalier_sword');
    const defaultSquareOptions=await page.evaluate(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').squareDetectorOptions);
    if(defaultSquareOptions?.minContrast!==75||defaultSquareOptions?.poseLandmarkCount!==8)throw new Error('Workbench did not export the default square-marker settings');
    await page.locator('#square-threshold-settings summary').click();
    await page.locator('#square-min-area').fill('76800');await page.click('#square-apply-thresholds');
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').squareDetectorOptions?.minBoundsArea===76800);
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').squareMarker===null);
    if(!(await page.locator('#square-threshold-status').textContent()).includes('Tracking restarted'))throw new Error('Applying square-marker settings did not report tracker reset');
    await page.click('#square-reset-thresholds');
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').squareDetectorOptions?.minBoundsArea===400);
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').squareMarker?.weaponId==='chevalier_sword');
    await page.evaluate(() => window.__setPoseMarker('soulsucker'));
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').squareMarker?.weaponId === 'soulsucker_sword');
    await page.uncheck('#square-marker');
    await page.setInputFiles('#calibration', calibration);
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('Calibration loaded'));
    const report={name:'held-out-report.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
      width:320,height:240,views:3,rmsPixels:Math.sqrt((0.42**2+0.95**2+0.61**2)/3),medianRmsPixels:0.61,p95RmsPixels:0.916,maxRmsPixels:0.95,
      thresholdPixels:1.5,maxViewThresholdPixels:1.0,passed:true,sourceOverlapCheck:'verified',perViewRmsPixels:[0.42,0.95,0.61],rejectedViews:[],
    }))};
    await page.setInputFiles('#calibration-report',report);
    await page.waitForFunction(()=>document.querySelector('#calibration-report-status').textContent.includes('Held-out PASS') &&
      document.querySelector('#calibration-report-status').textContent.includes('worst-view limit 1.000 px') &&
      document.querySelector('#calibration-report-status').textContent.includes('Source-frame overlap checked') &&
      document.querySelectorAll('#calibration-report-view ol li').length===3);
    if(await page.locator('#calibration-report-view ol li').count()!==3)
      throw new Error('Held-out calibration errors were not rendered as a per-view report');
    await page.click('#save-calibration');
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('saved locally'));
    if(await page.locator('#calibration-profile option').count()!==1 || await page.locator('#calibration-profile').inputValue()!=='320x240')
      throw new Error('Saved camera calibration profile was not listed');
    await page.click('#stop'); await page.click('#camera');
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('Saved calibration loaded'));
    await page.click('#load-calibration-profile');
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('Loaded 320 × 240 calibration for the active camera resolution'));
    await page.click('#delete-calibration-profile');
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('Removed saved 320 × 240 camera profile'));
    if(await page.locator('#calibration-profile option').count()!==1 || await page.locator('#calibration-profile').inputValue()!=='')
      throw new Error('Deleted camera calibration profile remained in the profile list');
    await page.setInputFiles('#calibration',calibration);
    await page.waitForFunction(()=>document.querySelector('#pose-status').textContent.includes('distortion inverse checked at 49 image locations') && document.querySelector('#pose-status').textContent.includes('max round-trip 0.000 px'));
    const invalidCalibration={name:'implausible-calibration.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...JSON.parse(calibration.buffer.toString()),fx:1,fy:1,cx:4000}))};
    await page.setInputFiles('#calibration',invalidCalibration);
    await page.waitForFunction(()=>document.querySelector('#pose-status').textContent.includes('Calibration rejected') && document.querySelector('#pose-status').textContent.includes('Focal length'));
    await page.setInputFiles('#calibration',calibration);
    await page.waitForFunction(()=>document.querySelector('#pose-status').textContent.includes('distortion inverse checked at 49 image locations'));
    if(process.env.PALMSTRIKE_PROFILE_SMOKE_ONLY==='1'){
      if(errors.length)throw new Error('Browser errors: '+errors.join('; '));
      console.log('Production Chromium calibration profile list/load/delete passed.');
      return;
    }
    await page.setInputFiles('#calibration', calibration);
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('Calibration loaded'));
    await page.evaluate(() => window.__setPoseMarker('both'));
    await page.check('#square-marker');
    await page.waitForFunction(() => {const m=JSON.parse(document.querySelector('#metrics').textContent || '{}');return m.squareObservations?.length===2 && m.smoothedSquarePoses?.chevalier_sword && m.smoothedSquarePoses?.soulsucker_sword && m.squareAxes?.chevalier_sword && m.squareAxes?.soulsucker_sword;});
    const previewAxes=await page.locator('#pose-3d-preview').evaluate(canvas=>{const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let x=0,y=0,z=0;for(let i=0;i<pixels.length;i+=4){if(pixels[i]>180&&pixels[i+1]<150&&pixels[i+2]<150)x++;if(pixels[i+1]>180&&pixels[i]<150&&pixels[i+2]<180)y++;if(pixels[i+2]>180&&pixels[i]<150&&pixels[i+1]<220)z++;}return{x,y,z};});
    if(previewAxes.x<3||previewAxes.y<3||previewAxes.z<3)throw new Error('3D metric pose preview did not draw all three local axes: '+JSON.stringify(previewAxes));
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#metrics').textContent||'{}').frames>0 && document.querySelector('#latency-chart').width>0 && document.querySelector('#fps-chart').width>0);
    await page.waitForFunction(()=>document.querySelector('[data-pose-id="chevalier_sword"] [data-field="rawPosition"]').textContent!=='—' && document.querySelector('[data-pose-id="soulsucker_sword"] [data-field="filteredOrientation"]').textContent!=='—');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').squarePose?.translation?.[2] > 0);
    await page.waitForFunction(() => { const p=JSON.parse(document.querySelector('#metrics').textContent || '{}').smoothedSquarePose;return p && p.held===false && p.threePosition[2]<0; });
    await page.evaluate(() => window.__setPoseMarker('duplicates'));
    await page.waitForFunction(() => {const m=JSON.parse(document.querySelector('#metrics').textContent || '{}');return m.squareObservations?.length===2 && m.squareObservations.every(o=>o.marker.weaponId==='chevalier_sword') && m.squareObservations[0].trackId!==m.squareObservations[1].trackId && Object.keys(m.smoothedSquareTrackPoses||{}).length===2 && Object.keys(m.squareTrackAxes||{}).length===2 && Number.isInteger(m.squareTrackingMetrics?.targetLossEvents) && Number.isInteger(m.squareTrackingMetrics?.reacquisitions) && Number.isInteger(m.squareTrackingMetrics?.decodedIdentityChanges);});
    await page.uncheck('#square-marker');
    await page.click('#freeze');
    async function exportMetrics(name) {
      const pending=page.waitForEvent('download');await page.locator('#export').evaluate(el=>el.click());
      const path=join(directory,name);await (await pending).saveAs(path);return JSON.parse(await readFile(path,'utf8'));
    }
    const frozenMetrics=await exportMetrics('before.json');await page.waitForTimeout(300);
    const laterMetrics=await exportMetrics('after.json');
    if(frozenMetrics.activeSeconds!==laterMetrics.activeSeconds)throw new Error('Frozen time changed active metrics');
    if(!frozenMetrics.poseHistory?.chevalier_sword?.some(sample=>sample.detected&&sample.reprojectionRmsPx!==null) ||
      !frozenMetrics.poseHistory?.soulsucker_sword?.some(sample=>sample.detected&&sample.filteredPosition) ||
      !frozenMetrics.performanceHistory?.some(sample=>Number.isFinite(sample.markerDetectionMs)&&Number.isFinite(sample.processedFps)))
      throw new Error('Metric export omitted per-marker pose or workbench performance history');
    await page.locator('#view').scrollIntoViewIfNeeded();
    for (const [x,y] of [[140,100],[180,100],[180,140],[140,140]]) {
      const box=await page.locator('#view').boundingBox();
      await page.mouse.click(box.x + x * box.width / 320, box.y + y * box.height / 240);
    }
    await page.waitForFunction(() => document.querySelector('#pose-status').textContent.includes('reprojection RMS'));
    const pose = await page.locator('#pose-status').textContent();
    if (!pose.includes('0.750')) throw new Error('Unexpected synthetic pose: ' + pose);
    await page.click('#resume');
    await page.check('#hands');
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').handInferenceFrames >= 1, null, { timeout: 120000 });
    await page.uncheck('#hands');
    await page.click('#record'); await page.waitForTimeout(1200); await page.click('#end-record');
    await page.waitForSelector('#download:visible');
    const pending = page.waitForEvent('download'); await page.click('#download');
    const recordingPath = join(directory, 'recording.webm'); await (await pending).saveAs(recordingPath);
    const checkerboardVideo=await page.evaluate(async()=>{
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const context=canvas.getContext('2d');
      const draw=()=>{context.fillStyle='#ddd';context.fillRect(0,0,320,240);for(let row=0;row<7;row++)for(let col=0;col<10;col++){context.fillStyle=(row+col)%2?'#fff':'#111';context.fillRect(40+col*24,36+row*24,24,24);}};
      draw();const recorder=new MediaRecorder(canvas.captureStream(15)),chunks=[];
      const completed=new Promise(resolve=>{recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};recorder.onstop=async()=>{const bytes=new Uint8Array(await new Blob(chunks,{type:recorder.mimeType}).arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));resolve({mimeType:recorder.mimeType,base64:btoa(binary)});};});
      recorder.start(100);const redraw=setInterval(draw,50);await new Promise(resolve=>setTimeout(resolve,1800));clearInterval(redraw);recorder.stop();return completed;
    });
    const path=join(directory,'checkerboard-replay.webm');await writeFile(path,Buffer.from(checkerboardVideo.base64,'base64'));
    await page.click('#stop'); await page.setInputFiles('#file', path);
    await page.waitForFunction(() => JSON.parse(document.querySelector('#metrics').textContent || '{}').frames >= 3);
    try{await page.waitForFunction(() => !document.querySelector('#replay-controls').disabled && Number(document.querySelector('#replay-timeline').max)>0.2,null,{timeout:30000});}
    catch(error){const diagnostics=await page.evaluate(()=>({duration:document.querySelector('#video').duration,timelineMax:document.querySelector('#replay-timeline').max,controlsDisabled:document.querySelector('#replay-controls').disabled,status:document.querySelector('#status').textContent}));throw new Error(`Replay metadata did not become usable: ${JSON.stringify(diagnostics)}; ${error.message}`);}
    const replayDuration=await page.locator('#replay-timeline').evaluate(el=>Number(el.max));
    await page.locator('#replay-timeline').evaluate((slider,duration)=>{slider.value=String(Math.min(0.15,duration/4));slider.dispatchEvent(new Event('input',{bubbles:true}));},replayDuration);
    await page.click('#wizard-start');
    await page.click('#replay-play');
    try { await page.waitForFunction(() => document.querySelector('#chess-status').textContent.includes('Found 54 subpixel corners'), null, { timeout: 30000 }); }
    catch { throw new Error('Guided checkerboard detection did not start on local replay: ' + await page.locator('#chess-status').textContent()); }
    await page.click('#replay-play');
    await page.check('#board-quality');
    const replayCaptureDownload=page.waitForEvent('download');await page.click('#capture-calibration');
    const replayCapture=await replayCaptureDownload;
    if(!/^palmstrike-checkerboard-[a-z0-9]+-01\.png$/.test(replayCapture.suggestedFilename()))throw new Error('Guided calibration did not capture a frame from local replay');
    await page.click('#wizard-reset');
    await page.evaluate(()=>{const video=document.querySelector('#video');video.pause();video.currentTime=Math.min(0.2,video.duration/3);});
    const beforeStep=await page.locator('#video').evaluate(video=>video.currentTime);
    const framesBeforeStep=await page.locator('#metrics').evaluate(el=>JSON.parse(el.textContent||'{}').frames);
    await page.click('#replay-forward');
    const afterStep=await page.locator('#video').evaluate(video=>video.currentTime);
    if(!(afterStep>beforeStep))throw new Error('Replay frame step did not advance media time');
    await page.waitForFunction(before=>JSON.parse(document.querySelector('#metrics').textContent||'{}').frames>before,framesBeforeStep);
    await page.selectOption('#replay-speed','2');
    if(await page.locator('#video').evaluate(video=>video.playbackRate)!==2)throw new Error('Replay speed control did not update playback rate');
    await page.locator('#replay-timeline').evaluate((slider,duration)=>{slider.value=String(duration*0.55);slider.dispatchEvent(new Event('input',{bubbles:true}));},replayDuration);
    const scrubbed=await page.locator('#video').evaluate(video=>video.currentTime);
    if(Math.abs(scrubbed-replayDuration*0.55)>0.1)throw new Error('Replay timeline did not seek to the selected time');
    await page.click('#replay-play');
    await page.waitForFunction(()=>!document.querySelector('#video').paused);
    await page.click('#replay-play');
    if (!(await page.locator('#pose-status').textContent()).includes('No calibration loaded')) throw new Error('Replay inherited camera calibration');
    if (errors.length) throw new Error(errors.join('; '));
    console.log('Camera workbench synthetic capture, recording and replay passed.');
  } finally { await browser.close(); await rm(directory, { recursive: true, force: true }); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
