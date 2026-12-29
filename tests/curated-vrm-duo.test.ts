import { expect,test } from 'bun:test';
import * as THREE from 'three';
import { AvatarSelection,DuelAvatarBorrow } from '../src/game/avatarSelection.ts';
import { BUNDLED_VRM_MODELS,DEFAULT_DUEL_VRM,FEATURED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { FighterRig } from '../src/fighterRig.ts';
import type { FighterPalette } from '../src/types.ts';
import type { ProceduralTextureSet } from '../src/textures.ts';
import type { VrmAvatarController } from '../src/vrmAvatar.ts';
import { GamePhase } from '../src/types.ts';

test('featured pair is exactly the two reviewed models; alternatives remain selectable',()=>{
  expect(DEFAULT_DUEL_VRM.p1.id).toBe('dress-style');
  expect(DEFAULT_DUEL_VRM.p2.id).toBe('space-suit');
  expect(FEATURED_VRM_MODELS.slice(0,2)).toEqual([DEFAULT_DUEL_VRM.p1,DEFAULT_DUEL_VRM.p2]);
  expect(new Set(FEATURED_VRM_MODELS.map(m=>m.id))).toEqual(new Set(BUNDLED_VRM_MODELS.map(m=>m.id)));
  expect(DEFAULT_DUEL_VRM.p1.triangles+DEFAULT_DUEL_VRM.p2.triangles)
    .toBeLessThan(BUNDLED_VRM_MODELS[1].triangles+BUNDLED_VRM_MODELS[2].triangles);
});

test('slot generation prevents stale automatic or replay loads from overriding new manual selection',()=>{
  const gate=new AvatarSelection();
  const p1=gate.begin('p1'),p2=gate.begin('p2'),manual=gate.begin('p1');
  expect(gate.current('p1',p1)).toBe(false);
  gate.finish('p1',p1);expect(gate.busy('p1')).toBe(true);
  expect(gate.current('p1',manual)).toBe(true);
  expect(gate.current('p2',p2)).toBe(true);
  gate.invalidateAll();expect(gate.current('p1',manual)).toBe(false);expect(gate.current('p2',p2)).toBe(false);
  expect(gate.busy('p1')).toBe(false);expect(gate.busy('p2')).toBe(false);
});

test('actual game defers automatic and saved VRM changes until a new match',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const body=source.slice(source.indexOf('  private discardStagedVrm('),source.indexOf('  private avatarRequestCurrent('));
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class TestGame {\n'+body+'\n}');
  const TestGame=new Function('GamePhase',js+';return TestGame')(GamePhase);
  const game:any=new TestGame(), selection=new AvatarSelection(), attached:any[]=[];
  let disposed=0;
  const make=(id:string)=>({id,dispose:()=>disposed++});
  Object.assign(game,{stagedVrms:{},phase:GamePhase.PLAYING,avatarSelection:selection,
    defaultVrmEnabled:()=>true,attachLoadedVrm:(...args:any[])=>attached.push(args)});
  const dress=make('dress'),space=make('space');
  game.stageOrAttachVrm('p1',dress,false);game.stageOrAttachVrm('p2',space,true);
  expect(attached).toEqual([]);expect(disposed).toBe(0);
  const t=selection.begin('p2');game.applyStagedVrms();
  expect(attached).toEqual([['p1',dress,false,true]]);
  selection.finish('p2',t);game.applyStagedVrms();
  expect(attached[1]).toEqual(['p2',space,true,true]);
  game.applyStagedVrms();expect(attached).toHaveLength(2);
  game.stageOrAttachVrm('p1',make('old'),false);game.stageOrAttachVrm('p1',make('new'),false);
  expect(disposed).toBe(1);game.defaultVrmEnabled=()=>false;game.applyStagedVrms();
  expect(disposed).toBe(2);expect(attached).toHaveLength(2);
});

test('real FighterRig borrows one remote-duel avatar and restores it without disposal or duplicate scene parents',()=>{
  const palette={gi:0,trim:0,skin:0,belt:0,gloves:0,boots:0,hair:0,eyeGlow:0,accent:0} as FighterPalette;
  const texture=new THREE.Texture();
  const textures={fabricBump:texture,contactShadow:texture} as unknown as ProceduralTextureSet;
  const owner=new FighterRig(palette,textures), remote1=new FighterRig(palette,textures),remote2=new FighterRig(palette,textures);
  const group=new THREE.Group(), bones=new Map<string,THREE.Object3D>();
  for(const name of ['leftHand','rightHand','hips']){const b=new THREE.Object3D();group.add(b);bones.set(name,b);}
  let disposed=0;
  const outlineModes:boolean[]=[];
  const avatar={group,info:{name:'Space Suit'},getBoneNode:(n:string)=>bones.get(n),setCameraPriority:(active:boolean)=>outlineModes.push(active),setFirstPersonView:()=>{},dispose:()=>disposed++} as unknown as VrmAvatarController;
  owner.attachVrm(avatar);
  const borrow=new DuelAvatarBorrow<VrmAvatarController>();
  expect(borrow.transfer(owner,remote1,avatar)).toBe(true);expect(group.parent).toBe(remote1.root);
  expect(owner.getVrmInfo()).toBeNull();expect(remote1.getVrmInfo()?.name).toBe('Space Suit');
  expect(borrow.transfer(owner,remote1,avatar)).toBe(true);
  expect(borrow.transfer(owner,remote2,avatar)).toBe(true);expect(group.parent).toBe(remote2.root);
  expect(remote1.getVrmInfo()).toBeNull();expect(disposed).toBe(0);
  borrow.release();borrow.release();expect(group.parent).toBe(owner.root);expect(remote2.getVrmInfo()).toBeNull();
  expect(outlineModes).toEqual([false,false,false,false]);
  remote1.dispose();remote2.dispose();expect(disposed).toBe(0);
  owner.dispose();expect(disposed).toBe(1);texture.dispose();
});

test('source routes defaults through same-origin models, keeps rival across arena changes, caps borrowing to duel',async()=>{
  const s=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const load=s.slice(s.indexOf('  private loadArena('),s.indexOf('  private async ensureGestureEngine('));
  expect(load).toContain('this.enemyRig.detachVrm(false)');
  expect(load).toContain('this.enemyRig.attachVrm(this.p2CustomVrm)');
  expect(load).not.toContain('BUNDLED_VRM_MODELS');
  expect(s).toContain("const duelRival = srv.mode === '1v1' && srv.selfTeam !== 'spectator' && srv.fighters.length === 2");
  expect(s).toContain('const model = DEFAULT_DUEL_VRM[slot]');
  expect(s).toContain('this.duelAvatar.release()');
});
