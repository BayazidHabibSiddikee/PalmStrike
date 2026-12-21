import { readFile, stat } from 'node:fs/promises';
import { evaluateTrackingFixture } from '../src/input/trackingBenchmark.ts';

const args=process.argv.slice(2);
if(args.length<1||args.length>3){
  console.error('Usage: npm run benchmark:tracking -- <annotated-replay.json> [--match-radius <normalized-distance>]');
  process.exit(2);
}
let matchRadius=0.08;
if(args.length>1){
  if(args.length!==3||args[1]!=='--match-radius'){console.error('Expected --match-radius followed by a number.');process.exit(2);}
  matchRadius=Number(args[2]);
}
try{
  const info=await stat(args[0]);
  if(!info.isFile()||info.size>64*1024*1024)throw new Error('Fixture must be a local file no larger than 64 MiB.');
  const fixture=JSON.parse(await readFile(args[0],'utf8'));
  process.stdout.write(`${JSON.stringify(evaluateTrackingFixture(fixture,matchRadius),null,2)}\n`);
}catch(error){
  console.error(`Tracking fixture evaluation failed: ${error instanceof Error?error.message:String(error)}`);
  process.exitCode=2;
}
