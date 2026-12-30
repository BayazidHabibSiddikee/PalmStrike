extends SceneTree
# Run with --duel-practice to create two fighters. Controlled server snapshots.
func _initialize():
 call_deferred("run")

func run():
 var actor=load("res://main.tscn").instantiate()
 root.add_child(actor)
 await process_frame
 var a=[0,0.9,PI,100,100,false,"none",0,false,false,false]
 var b=[0,-0.9,0,100,30,false,"none",0,false,false,false]
 var packet={"v":1,"kind":"state","seq":1,"match":"fixture","phase":"fighting","arena":"mountain_dojo","round":1,"countdown":0,"transition":0,"a":a,"b":b}
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 packet.seq=2
 a[4]=50
 a[5]=true
 a[6]="special"
 packet.spells=[[1,0,1,0,0.9]]
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 assert(actor.online_orbs.size()==1)
 assert(actor.online_orbs[1].balls.size()==2)
 assert(actor.fight.health==[100,100])
 packet.seq=3
 packet.spells=[[1,0,1,0,0.4]]
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 var before:Vector3=actor.online_orbs[1].pos
 actor.update_online_effects(0.03)
 assert(actor.online_orbs[1].pos.z < before.z)
 packet.seq=4
 packet.spells=[]
 packet.events=[[8,0,1,0,-0.9,30]]
 b[3]=70
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 assert(actor.online_orbs.is_empty())
 assert(actor.online_impact_count==1)
 assert(actor.fight.health==[100,70])
 packet.seq=5
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 assert(actor.online_impact_count==1)
 packet.seq=6
 a[4]=0
 a[5]=false
 b[3]=55
 packet.events.append([9,0,1,0,-0.9,15])
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 assert(actor.online_impact_count==2)
 assert(actor.fight.health==[100,55])
 packet.seq=7
 a[0]=1
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 var start:Vector3=actor.visual_root.global_position
 assert(start.distance_to(actor.online_target)>0.1)
 await process_frame
 assert(actor.visual_root.global_position.distance_to(actor.online_target)<start.distance_to(actor.online_target))
 packet.seq=8
 packet.round=2
 packet.countdown=3
 packet.events=[]
 assert(actor.receive_online_packet(JSON.stringify(packet)))
 assert(actor.online_impact_count==0 and actor.online_orbs.is_empty() and actor.online_impact.is_empty())
 print("CHI RIG PASS: twin orb motion, deduplication, authoritative 30/15 HP, smooth positions and round cleanup")
 quit()
