const defaultUrl = 'https://palmstrike-arena.palmstrike-bhs04.workers.dev';
const workerUrl = new URL(process.env.PALMSTRIKE_ARENA_URL || defaultUrl);
workerUrl.pathname = '/api/health';
const requireVoice = process.argv.includes('--require-voice');

try {
  const response = await fetch(workerUrl, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Health endpoint returned HTTP ${response.status}.`);

  const health = await response.json();
  if (health?.ok !== true || typeof health.rooms !== 'number') {
    throw new Error('Worker returned an invalid arena health response.');
  }
  if (!health.voice || typeof health.voice.sfuConfigured !== 'boolean' || typeof health.voice.turnConfigured !== 'boolean') {
    throw new Error('Worker is outdated: voice health fields are missing. Deploy the current cloudflare/worker.js before release.');
  }

  console.log(`Worker healthy: ${health.rooms} room(s); SFU ${health.voice.sfuConfigured ? 'configured' : 'not configured'}; TURN ${health.voice.turnConfigured ? 'configured' : 'not configured'}.`);
  if (requireVoice && (!health.voice.sfuConfigured || !health.voice.turnConfigured)) {
    throw new Error('Voice release check failed: configure both the Realtime SFU and TURN secrets.');
  }
} catch (error) {
  console.error(`Deployed Worker check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
