import {test,expect} from 'bun:test';
import {ARENAS, SELECTABLE_ARENAS,FIGHT_ARENAS} from '../src/constants.ts';
import {ArenaId} from '../src/types.ts';

test('browser boot disables unrelated simulator even after XRBlocks URL presets, and exposes retry on failure',async()=>{
 const src=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
 const boot=src.slice(src.lastIndexOf("document.addEventListener('DOMContentLoaded'"));
 const js=new Bun.Transpiler({loader:'ts'}).transformSync(boot);
 for(const success of [true,false]){
  let removed=0,shown=0,reload=0;
  let handler!:()=>void,click!:()=>void;
  const msg={textContent:'Preparing'};
  const doc={
   addEventListener:(event:string,callback:()=>void)=>{expect(event).toBe('DOMContentLoaded');handler=callback;},
   getElementById:(id:string)=>id==='ps-boot'?{remove:()=>removed++}:id==='ps-boot-message'?msg:
    id==='ps-boot-retry'?{removeAttribute:(name:string)=>{expect(name).toBe('hidden');shown++;},addEventListener:(_:string,cb:()=>void)=>{click=cb;}}:null,
  };
  class Options{enableSimulator=true;xrButton={alwaysAutostartSimulator:true,showEnterSimulatorButton:true,enabled:true};enableVR(){}}
  let configured:Options|undefined;
  const xb={Options,add:()=>{},init:(options:Options)=>{configured=options;return success?Promise.resolve():Promise.reject(new Error('fixture startup failure'));}};
  new Function('document','xb','navigator','location','PalmStrikeScript','console',js)(doc,xb,{}, {reload:()=>reload++},class {}, {error:()=>{}});
  handler();
  await Promise.resolve();await Promise.resolve();
  expect(configured?.enableSimulator).toBe(false);
  expect(configured?.xrButton.alwaysAutostartSimulator).toBe(false);
  expect(configured?.xrButton.showEnterSimulatorButton).toBe(false);
  expect(configured?.xrButton.enabled).toBe(false);
  if(success){expect(removed).toBe(1);expect(shown).toBe(0);}
  else {expect(removed).toBe(0);expect(shown).toBe(1);expect(msg.textContent).toContain('could not start');click();expect(reload).toBe(1);}
 }
});

test('actual title arena renderer preserves button identities and focus through match-state polls',async()=>{
 const src=await Bun.file(new URL('../src/hud.ts',import.meta.url)).text();
 const start=src.indexOf('  private renderTitleArenaStrip('),end=src.indexOf('  private renderModal(',start);
 const js=new Bun.Transpiler({loader:'ts'}).transformSync('class Fixture { '+src.slice(start,end)+' }');
 type Button={disabled:boolean;className:string;dataset:Record<string,string>;classList:{toggle:(name:string,on:boolean)=>void};setAttribute:(name:string,val:string)=>void;querySelector:()=>{textContent:string};addEventListener:(ev:string,fn:()=>void)=>void;click?:()=>void};
 let created=0;
 const selected:ArenaId[]=[];
 const doc={createElement:():Button=>{
   created++;
   const meta={textContent:''};
   const btn:Button={disabled:false,className:'',dataset:{},classList:{toggle:()=>{}},setAttribute:()=>{},querySelector:()=>meta,addEventListener:(_,fn)=>{btn.click=fn;}};
   return btn;
 }};
 const Fixture=new Function('ARENAS','SELECTABLE_ARENAS','document',js+';return Fixture;')(ARENAS,SELECTABLE_ARENAS,doc);
 const nodes:Button[]=[];
 const fixture=Object.assign(new Fixture(),{titleArenaButtons:new Map(),arenaStripEl:{appendChild:(b:Button)=>nodes.push(b)},callbacks:{onSelectArena:(id:ArenaId)=>selected.push(id)}});
 fixture.renderTitleArenaStrip({arenaId:ArenaId.DARK_ARENA,save:{unlockedArenas:[ArenaId.DARK_ARENA]}});
 const before=nodes.slice();
 for(let i=0;i<100;i++)fixture.renderTitleArenaStrip({arenaId:FIGHT_ARENAS[i%5],save:{unlockedArenas:FIGHT_ARENAS}});
 expect(created).toBe(SELECTABLE_ARENAS.length);
 expect(nodes).toEqual(before);
 const dark=fixture.titleArenaButtons.get(ArenaId.DARK_ARENA);
 expect(dark.disabled).toBe(false);dark.click();
 expect(selected).toEqual([ArenaId.DARK_ARENA]);
 expect(fixture.titleArenaButtons.get(ArenaId.TRAINING_VILLAGE).disabled).toBe(true);
});
