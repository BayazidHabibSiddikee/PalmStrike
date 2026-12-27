// A low-bandwidth, server-relayed call for two active fighters only.
export class DuelVideo {
  private panel = document.createElement('section');
  private action = document.createElement('button');
  private voice = document.createElement('button');
  private mode: 'video' | 'voice' = 'video';
  private stop = document.createElement('button');
  private mic = document.createElement('button');
  private remote = document.createElement('img');
  private local = document.createElement('video');
  private status = document.createElement('div');
  private enabled = false;
  private state = 'idle';
  private id = '';
  private timer = 0;
  private timeout = 0;
  private stream?: MediaStream;
  private audio?: AudioContext;
  private input?: MediaStream;
  private processor?: ScriptProcessorNode;
  private nextSound = 0;
  private generation = 0;
  private hide = () => { if (document.hidden) this.end(); };
  private leave = () => this.end();

  constructor(parent: HTMLElement, private send: (msg: Record<string,unknown>) => void,
              private camera: () => MediaStreamTrack | undefined) {
    this.panel.style.cssText = 'position:absolute;left:8px;top:24%;max-width:min(230px,48vw);background:#101729ef;color:white;padding:6px;border-radius:10px;z-index:24;pointer-events:auto;font:13px/1.35 system-ui';
    this.panel.hidden = true;
    this.remote.width = 144;
    this.remote.alt = 'Opponent';
    this.local.width = 54;
    this.local.muted = this.local.playsInline = true;
    this.status.setAttribute('role','status');
    this.panel.append(this.status,this.remote,this.local);
    for (const button of [this.action,this.voice,this.stop,this.mic]) {
      button.type = 'button';
      button.className = 'ps-cal-preset-btn';
      this.panel.append(button);
    }
    this.action.onclick = () => this.choose();
    this.voice.textContent = 'Voice call';
    this.voice.onclick = () => { this.mode = 'voice'; this.state = 'confirm'; this.render(); };
    this.stop.onclick = () => this.end();
    this.mic.onclick = () => void this.toggleMic();
    document.addEventListener('visibilitychange',this.hide);
    window.addEventListener('pagehide',this.leave);
    parent.append(this.panel);
    this.render();
  }
  enable(value: boolean) {
    if (value === this.enabled) return;
    this.enabled = value;
    if (!value) this.end();
    this.panel.hidden = !value;
  }
  private render(note = '') {
    const live = this.state === 'live';
    const invite = this.state === 'invite';
    const prompt = invite || this.state === 'confirm';
    this.remote.hidden = this.local.hidden = !live || this.mode !== 'video';
    this.mic.hidden = !live;
    this.voice.hidden = this.state !== 'idle';
    this.action.hidden = live || this.state === 'waiting';
    this.stop.hidden = this.state === 'idle';
    this.stop.textContent = live ? (this.mode === 'voice' ? 'End voice' : 'Stop video') : invite ? 'Decline' : 'Cancel';
    this.mic.textContent = this.input ? 'Mute mic' : 'Enable mic';
    this.action.textContent = this.mode === 'voice' && prompt ? (invite ? 'Accept voice' : 'Invite voice') : invite ? 'Accept & share' : prompt ? 'Invite & share' : 'Video call';
    this.status.textContent = note || (prompt ? (invite ? 'Video invitation. ' : '') +
      (this.mode === 'voice' ? 'Voice only; camera stays private. Mic off until enabled. Your opponent can record audio.' : 'Both cameras will be shared through the server if accepted. Your opponent can record you. Mic off. Adults only.')
      : live ? (this.mode === 'voice' ? 'Voice connected · enable mic to speak' : 'Live video · opponent only') : this.state === 'waiting' ? 'Waiting for consent…' : '');
  }
  private choose() {
    if (!this.enabled || document.hidden) return;
    if (this.state === 'idle') { this.mode = 'video'; this.state = 'confirm'; this.render(); return; }
    if (!['confirm','invite'].includes(this.state)) return;
    const accept = this.state === 'invite';
    this.state = 'waiting';
    this.render();
    try {
      this.audio ??= new AudioContext();
      void this.audio.resume().catch(() => {});
    } catch { /* Video can still work without audio support. */ }
    this.send({op:accept ? 'accept' : 'request', id:this.id, mode:this.mode});
    clearTimeout(this.timeout);
    this.timeout = window.setTimeout(() => this.end(true,'No answer. Try again.'),21000);
  }
  receive(msg: Record<string, unknown>) {
    if (msg.op === 'waiting' && this.state !== 'waiting') { this.send({op:'stop',id:msg.id}); return; }
    if (!this.enabled || typeof msg.id !== 'string' || document.hidden) return;
    if (msg.op === 'invite' && (this.state === 'idle' || this.state === 'confirm' || (this.state === 'waiting' && !this.id))) {
      clearTimeout(this.timeout);
      this.id = msg.id;
      this.mode = msg.mode === 'voice' ? 'voice' : 'video';
      this.state = 'invite';
      this.render();
      this.timeout = window.setTimeout(() => this.end(),20000);
      return;
    }
    if (msg.op === 'waiting' && !this.id && this.state === 'waiting') this.id = msg.id;
    if (!this.id || this.id !== msg.id) return;
    if (msg.op === 'stop') { this.end(false,'Call ended'); return; }
    if (msg.op === 'live' && this.state === 'waiting') {
      clearTimeout(this.timeout);
      this.timeout = window.setTimeout(() => this.end(),180000);
      this.state = 'live';
      if (this.mode === 'video') { this.render('Opening camera…'); void this.start(this.generation); }
      else this.render();
      return;
    }
    if (this.state !== 'live' || typeof msg.data !== 'string') return;
    if (msg.op === 'frame' && this.mode === 'video') this.remote.src = 'data:image/jpeg;base64,' + msg.data;
    if (msg.op === 'audio' && this.audio) {
      const ctx = this.audio;
      const bytes = atob(msg.data);
      if (!bytes.length || this.nextSound > ctx.currentTime + 0.35) return;
      const buffer = ctx.createBuffer(1,bytes.length,12000);
      const channel = buffer.getChannelData(0);
      for (let i=0;i<bytes.length;i++) channel[i]=(bytes.charCodeAt(i)-128)/256;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      this.nextSound = Math.max(this.nextSound,ctx.currentTime);
      source.start(this.nextSound);
      this.nextSound += buffer.duration;
    }
  }
  private async start(epoch: number) {
    try {
      const track = this.camera();
      const stream = track ? new MediaStream([track.clone()]) :
        await navigator.mediaDevices.getUserMedia({video:{width:320,height:240},audio:false});
      if (epoch !== this.generation) { stream.getTracks().forEach(t=>t.stop()); return; }
      this.stream = stream;
      stream.getVideoTracks()[0].onended = () => { if (epoch === this.generation) this.end(); };
      this.local.srcObject = stream;
      await this.local.play();
      if (epoch !== this.generation) return;
      const canvas = document.createElement('canvas');
      canvas.width = 160; canvas.height = 120;
      const ctx = canvas.getContext('2d')!;
      this.render();
      this.timer = window.setInterval(() => {
        if (epoch !== this.generation || document.hidden || this.local.readyState < 2) return;
        ctx.drawImage(this.local,0,0,160,120);
        let data = canvas.toDataURL('image/jpeg',0.5).split(',')[1];
        if (data.length > 14000) data = canvas.toDataURL('image/jpeg',0.25).split(',')[1];
        if (data.length <= 14000) this.send({op:'frame',id:this.id,data});
      },150);
    } catch { if (epoch === this.generation) this.end(true,'Camera unavailable'); }
  }
  private async toggleMic() {
    if (!this.audio) { try { this.audio = new AudioContext(); } catch { this.render('Audio unavailable'); return; } }
    const ctx = this.audio;
    if (!ctx || this.state !== 'live') return;
    if (this.input) { this.mute(); this.render(); return; }
    this.mic.disabled = true;
    try {
      await ctx.resume();
      if (ctx !== this.audio) return;
      const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true},video:false});
      if (ctx !== this.audio) { stream.getTracks().forEach(t=>t.stop()); return; }
      this.input = stream;
      const node = this.processor = ctx.createScriptProcessor(4096,1,1);
      ctx.createMediaStreamSource(stream).connect(node);
      node.connect(ctx.destination);
      node.onaudioprocess = e => {
        if (this.input !== stream || document.hidden) return;
        const signal = e.inputBuffer.getChannelData(0);
        let raw = '';
        for (let i=0;i<signal.length;i+=ctx.sampleRate/12000)
          raw += String.fromCharCode(Math.max(0,Math.min(255,128+signal[Math.floor(i)]*127)));
        this.send({op:'audio',id:this.id,data:btoa(raw)});
      };
      this.render();
    } catch { if (ctx === this.audio) { this.mute(); this.render('Microphone unavailable'); } }
    finally { this.mic.disabled = false; }
  }
  private mute() {
    this.processor?.disconnect();
    this.processor = undefined;
    this.input?.getTracks().forEach(t=>t.stop());
    this.input = undefined;
  }
  private end(notify=true,note='') {
    this.generation++;
    clearInterval(this.timer); clearTimeout(this.timeout);
    this.mute();
    void this.audio?.close().catch(()=>{});
    this.audio = undefined;
    this.nextSound = 0;
    this.stream?.getTracks().forEach(t=>t.stop());
    this.stream = undefined;
    this.local.srcObject = null;
    this.remote.removeAttribute('src');
    const id = this.id;
    this.id = '';
    this.state = 'idle';
    this.mode = 'video';
    this.render(note);
    if (notify && id) this.send({op:'stop',id});
  }
  dispose() {
    this.end();
    this.panel.remove();
    document.removeEventListener('visibilitychange',this.hide);
    window.removeEventListener('pagehide',this.leave);
  }
}
