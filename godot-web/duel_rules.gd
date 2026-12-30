extends RefCounted
# Local prototype only. Base PalmStrike values, without style/pack multipliers.
const STATS={"LEFT_PUNCH":[8,12],"PUNCH":[10,14],"KICK":[17,18]}
var health=[100,100]
var meter=[0,0]
var reserve=[false,false]
var casting=[0,0]
var resolved=[true,true]
var serial=[0,0]
var active=["GUARD","GUARD"]
var winner=-1
func can_cast(id:int)->bool:
 return winner==-1 and (meter[id]>=100 or (reserve[id] and meter[id]==50))
func begin(id:int,move:String)->bool:
 if winner!=-1 or not move in ["LEFT_PUNCH","PUNCH","KICK","BLOCK","CHI"]: return false
 if move=="CHI" and not can_cast(id): return false
 active[id]=move
 serial[id]+=1
 resolved[id]=false
 casting[id]=0
 if move=="CHI":
  casting[id]=15 if reserve[id] else 30
  meter[id]=0 if reserve[id] else 50
  reserve[id]=not reserve[id]
 return true
func hit(id:int,move:String,blocked:bool)->int:
 if winner!=-1 or resolved[id] or active[id]!=move: return 0
 var damage=0
 if move=="CHI": damage=casting[id]
 elif STATS.has(move): damage=STATS[move][0]
 else: return 0
 resolved[id]=true
 # A blocked light strike chips; heavy and Chi bypass this prototype guard.
 if blocked and move in ["PUNCH","LEFT_PUNCH"]: damage=2
 if damage<=0:return 0
 var other=1-id
 health[other]=maxi(0,health[other]-damage)
 if STATS.has(move) and not reserve[id]:
  meter[id]=mini(100,meter[id]+(5 if blocked and move!="KICK" else STATS[move][1]))
 if health[other]==0: winner=id
 return damage
