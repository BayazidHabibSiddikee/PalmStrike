extends Node2D
signal command(name:String)
var axis := Vector2.ZERO
var stick_id := -1
var active_touches := {}
var match_over := false
var registered := {}
var stick_center := Vector2.ZERO
var stick_radius := 56.0
func _ready():
 get_viewport().size_changed.connect(queue_redraw)
func layout():
 var size=get_viewport_rect().size
 var unit=minf(size.x,size.y)
 stick_radius=unit*0.12
 stick_center=Vector2(size.x*0.15,size.y*0.77)
 var radius=unit*0.078
 registered={}
 for spec in [["PUNCH",0.79,0.71],["KICK",0.92,0.71],["BLOCK",0.79,0.90],["CHI",0.92,0.90],["VIEW",0.92,0.18]]:
  registered[spec[0]]=[Vector2(size.x*spec[1],size.y*spec[2]),radius]
 if match_over: registered["REMATCH"]=[Vector2(size.x*0.50,size.y*0.73),radius*1.2]
func _draw():
 layout()
 var font=ThemeDB.fallback_font
 draw_circle(stick_center,stick_radius,Color(0.08,0.12,0.19,0.72))
 draw_arc(stick_center,stick_radius,0,TAU,48,Color(0.55,0.73,0.85,0.9),2.0,true)
 draw_circle(stick_center+Vector2(axis.x,-axis.y)*stick_radius*0.65,stick_radius*0.38,Color(0.42,0.72,0.87,0.93))
 for name in registered:
  var center:Vector2=registered[name][0]
  var radius:float=registered[name][1]
  var color=Color("#286b80") if name=="CHI" else Color("#314457")
  if name in active_touches.values(): color=Color("#447e95")
  draw_circle(center,radius,Color(color,0.85))
  draw_arc(center,radius,0,TAU,40,Color(0.76,0.85,0.94,0.9),2,true)
  var title="GUARD" if name=="BLOCK" else name
  var fsize=mini(18,int(radius*0.43))
  var width=font.get_string_size(title,HORIZONTAL_ALIGNMENT_LEFT,-1,fsize).x
  draw_string(font,center+Vector2(-width*0.5,fsize*0.3),title,HORIZONTAL_ALIGNMENT_LEFT,-1,fsize,Color.WHITE)
func steering(pos:Vector2):
 var vec=(pos-stick_center)/stick_radius
 axis=Vector2(vec.x,-vec.y).limit_length(1)
 if axis.length()<0.12: axis=Vector2.ZERO
 queue_redraw()
func clear():
 axis=Vector2.ZERO
 stick_id=-1
 active_touches.clear()
 queue_redraw()
func _notification(what):
 if what==NOTIFICATION_APPLICATION_PAUSED or what==NOTIFICATION_APPLICATION_FOCUS_OUT:
  clear()
func _input(event):
 if event is InputEventScreenTouch:
  layout()
  if event.pressed:
   if active_touches.has(event.index) or event.index==stick_id:return
   if not match_over and stick_id==-1 and event.position.distance_to(stick_center)<=stick_radius*1.25:
    stick_id=event.index
    steering(event.position)
    get_viewport().set_input_as_handled()
    return
   for name in registered:
    if event.position.distance_to(registered[name][0])<=registered[name][1]:
     if match_over and name not in ["VIEW","REMATCH"]:return
     active_touches[event.index]=name
     command.emit(name)
     queue_redraw()
     get_viewport().set_input_as_handled()
     return
  else:
   if event.index==stick_id:
    axis=Vector2.ZERO
    stick_id=-1
   active_touches.erase(event.index)
   queue_redraw()
 elif event is InputEventScreenDrag and event.index==stick_id:
  steering(event.position)
  get_viewport().set_input_as_handled()
