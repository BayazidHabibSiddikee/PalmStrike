extends RefCounted
# Browser frame-time policy only. Never change recognition, simulation,
# server messages, model geometry, or arena selection.
const LEVELS=["Cinematic","Balanced","Smooth"]
var mode="Auto"
var level=1
var slow_windows=0
var fast_windows=0

func set_mode(value:String)->bool:
 if not value in ["Auto","Cinematic","Smooth"]:return false
 if mode==value:return false
 mode=value
 slow_windows=0
 fast_windows=0
 level=2 if mode=="Smooth" else 0 if mode=="Cinematic" else 1
 return true

func observe(p50:float,p90:float,camera_pressure:float)->bool:
 if mode!="Auto" or not is_finite(p50) or not is_finite(p90) or not is_finite(camera_pressure) or p50<=0 or p90<p50 or camera_pressure<0:return false
 # Prefer fresh hand observations over expensive shadows. Require two
 # consecutive bad windows; 8 sustained good windows before upgrading.
 if p50>35.0 or p90>70.0 or camera_pressure>220.0:
  fast_windows=0
  slow_windows+=1
  if slow_windows>=2 and level<2:
   level+=1
   slow_windows=0
   return true
 elif p50<20.0 and p90<30.0 and camera_pressure<115.0:
  slow_windows=0
  fast_windows+=1
  if fast_windows>=8 and level>0:
   level-=1
   fast_windows=0
   return true
 else:
  slow_windows=0
  fast_windows=0
 return false
