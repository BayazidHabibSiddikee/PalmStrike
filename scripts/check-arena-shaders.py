"""Compile/link expanded Three.js GLSL in a surfaceless Mesa OpenGL ES 3
context. CPU-only, no external browser, no render/FPS claim.
Usage: bun scripts/export-arena-shaders.ts > /tmp/arena-shaders.json
        python scripts/check-arena-shaders.py /tmp/arena-shaders.json
"""
import ctypes as c
import json, os, sys
os.environ.setdefault("EGL_PLATFORM","surfaceless")
os.environ.setdefault("LIBGL_ALWAYS_SOFTWARE","1")
os.environ.setdefault("MESA_SHADER_CACHE_DISABLE","true")
egl=c.CDLL("libEGL.so.1")
gl=c.CDLL("libGLESv2.so.2")
I=c.c_int;U=c.c_uint;P=c.c_void_p;S=c.c_char_p
def bind(lib,name,ret,args):
    f=getattr(lib,name);f.restype=ret;f.argtypes=args;return f
get_display=bind(egl,"eglGetDisplay",P,[P])
initialize=bind(egl,"eglInitialize",U,[P,c.POINTER(I),c.POINTER(I)])
choose=bind(egl,"eglChooseConfig",U,[P,c.POINTER(I),c.POINTER(P),I,c.POINTER(I)])
api=bind(egl,"eglBindAPI",U,[U])
surface=bind(egl,"eglCreatePbufferSurface",P,[P,P,c.POINTER(I)])
context=bind(egl,"eglCreateContext",P,[P,P,P,c.POINTER(I)])
make=bind(egl,"eglMakeCurrent",U,[P,P,P,P])
display=get_display(None);major=I();minor=I()
if not display or not initialize(display,c.byref(major),c.byref(minor)):raise RuntimeError("Mesa EGL surfaceless context unavailable")
assert api(0x30A0),"No OpenGL ES API"
attrs=(I*13)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3038)
cfg=P();count=I()
assert choose(display,attrs,c.byref(cfg),1,c.byref(count)) and count.value>0,"No ES3 config"
side=128
s=surface(display,cfg,(I*5)(0x3057,side,0x3056,side,0x3038))
ctx=context(display,cfg,None,(I*3)(0x3098,3,0x3038))
assert s and ctx and make(display,s,s,ctx),"Cannot activate GLES3 context"
get_string=bind(gl,"glGetString",S,[U]);print("Compiler:",get_string(0x1F01).decode(),get_string(0x1F02).decode())
create=bind(gl,"glCreateShader",U,[U])
source=bind(gl,"glShaderSource",None,[U,I,c.POINTER(S),c.POINTER(I)])
compile_=bind(gl,"glCompileShader",None,[U])
shader_iv=bind(gl,"glGetShaderiv",None,[U,U,c.POINTER(I)])
shader_log=bind(gl,"glGetShaderInfoLog",None,[U,I,c.POINTER(I),P])
new_program=bind(gl,"glCreateProgram",U,[])
attach=bind(gl,"glAttachShader",None,[U,U])
link=bind(gl,"glLinkProgram",None,[U])
program_iv=bind(gl,"glGetProgramiv",None,[U,U,c.POINTER(I)])
program_log=bind(gl,"glGetProgramInfoLog",None,[U,I,c.POINTER(I),P])
delete_shader=bind(gl,"glDeleteShader",None,[U])
delete_program=bind(gl,"glDeleteProgram",None,[U])
def checked(obj,query,log,status,label):
    ok=I();query(obj,status,c.byref(ok))
    if not ok.value:
        size=I();query(obj,0x8B84,c.byref(size));buf=c.create_string_buffer(max(size.value,1))
        log(obj,len(buf),None,buf);raise RuntimeError(label+": "+buf.value.decode())
def compile_shader(kind,text,label):
    sh=create(kind);raw=text.encode();ptr=S(raw);length=I(len(raw))
    source(sh,1,c.byref(ptr),c.byref(length));compile_(sh)
    checked(sh,shader_iv,shader_log,0x8B81,label);return sh
# Exercise the actual post shader with a synthetic checker/gradient texture.
# A successful compile alone does not prove the shutter changes pixels.
use=bind(gl,"glUseProgram",None,[U])
get_attr=bind(gl,"glGetAttribLocation",I,[U,S])
get_uniform=bind(gl,"glGetUniformLocation",I,[U,S])
gen_buffer=bind(gl,"glGenBuffers",None,[I,c.POINTER(U)])
bind_buffer=bind(gl,"glBindBuffer",None,[U,U])
buffer_data=bind(gl,"glBufferData",None,[U,c.c_ssize_t,P,U])
enable=bind(gl,"glEnableVertexAttribArray",None,[U])
attrib=bind(gl,"glVertexAttribPointer",None,[U,I,U,c.c_ubyte,I,P])
gen_vao=bind(gl,"glGenVertexArrays",None,[I,c.POINTER(U)])
bind_vao=bind(gl,"glBindVertexArray",None,[U])
gen_tex=bind(gl,"glGenTextures",None,[I,c.POINTER(U)])
bind_tex=bind(gl,"glBindTexture",None,[U,U])
tex_param=bind(gl,"glTexParameteri",None,[U,U,I])
tex_image=bind(gl,"glTexImage2D",None,[U,I,I,I,I,I,U,U,P])
uniform1i=bind(gl,"glUniform1i",None,[I,I])
uniform1f=bind(gl,"glUniform1f",None,[I,c.c_float])
uniform3f=bind(gl,"glUniform3f",None,[I,c.c_float,c.c_float,c.c_float])
uniform4fv=bind(gl,"glUniform4fv",None,[I,I,c.POINTER(c.c_float)])
viewport=bind(gl,"glViewport",None,[I,I,I,I])
draw=bind(gl,"glDrawArrays",None,[U,I,I])
read=bind(gl,"glReadPixels",None,[I,I,I,I,U,U,P])
clear_color=bind(gl,"glClearColor",None,[c.c_float,c.c_float,c.c_float,c.c_float])
clear=bind(gl,"glClear",None,[U])
delete_buffers=bind(gl,"glDeleteBuffers",None,[I,c.POINTER(U)])
delete_textures=bind(gl,"glDeleteTextures",None,[I,c.POINTER(U)])
delete_vaos=bind(gl,"glDeleteVertexArrays",None,[I,c.POINTER(U)])
def verify_shutter(program,name):
    use(program)
    vao=U();gen_vao(1,c.byref(vao));bind_vao(vao)
    vbo=U();gen_buffer(1,c.byref(vbo));bind_buffer(0x8892,vbo)
    verts=(c.c_float*20)(-1,-1,0,0,0,1,-1,0,1,0,-1,1,0,0,1,1,1,0,1,1)
    buffer_data(0x8892,c.sizeof(verts),verts,0x88E4)
    for field,n,offset in [(b"position",3,0),(b"uv",2,12)]:
        loc=get_attr(program,field);assert loc>=0;enable(loc);attrib(loc,n,0x1406,0,20,P(offset))
    tex=U();gen_tex(1,c.byref(tex));bind_tex(0x0DE1,tex)
    for p,v in [(0x2801,0x2601),(0x2800,0x2601),(0x2802,0x812F),(0x2803,0x812F)]:tex_param(0x0DE1,p,v)
    pixels=bytearray()
    for y in range(side):
        for x in range(side):
            shade=65 if (x//2+y//2)%2 else 185
            pixels.extend([shade,110+(x*80//side),145,255])
    buf=(c.c_ubyte*len(pixels)).from_buffer(pixels)
    tex_image(0x0DE1,0,0x8058,side,side,0,0x1908,0x1401,buf)
    uni=lambda field:get_uniform(program,field.encode())
    uniform1i(uni("psFrame"),0);uniform1f(uni("psAspect"),1)
    viewport(0,0,side,side)
    def frame(tone,velocity,enabled=1):
        uniform3f(uni("psTone"),*tone);uniform1f(uni("psEnabled"),enabled)
        hands=(c.c_float*16)(.5,.5,velocity,0,-1,-1,0,0,-1,-1,0,0,-1,-1,0,0)
        uniform4fv(uni("psHands[0]"),4,hands)
        clear_color(0,0,0,1);clear(0x4000);draw(5,0,4)
        output=(c.c_ubyte*(side*side*4))();read(0,0,side,side,0x1908,0x1401,output)
        return bytes(output)
    plain=frame((1,1,1),0);grade=frame((1.1,.95,.9),0);blur=frame((1.1,.95,.9),.012)
    assert plain!=grade,name+" no color grade readback"
    changed=0
    for y in range(side):
        for x in range(side):
            i=(y*side+x)*4
            if blur[i:i+3]!=grade[i:i+3]:
                assert ((x+.5)/side-.5)**2+((y+.5)/side-.5)**2<.095**2,name+" blur escaped local shutter"
                changed+=1
    assert changed>0,name+" no local motion-blur readback"
    disabled=frame((1.1,.95,.9),.012,0)
    assert all(disabled[i:i+3]==bytes(3) for i in range(0,len(disabled),4)),name+" disabled pass wrote pixels"
    print("  Grade and localized shutter rendered:",changed,"changed pixels")
    delete_buffers(1,c.byref(vbo));delete_textures(1,c.byref(tex));delete_vaos(1,c.byref(vao))
programs=json.load(open(sys.argv[1]))
for name,p in programs.items():
    v=compile_shader(0x8B31,p["vertex"],name+" vertex");f=compile_shader(0x8B30,p["fragment"],name+" fragment")
    program=new_program();attach(program,v);attach(program,f);link(program)
    checked(program,program_iv,program_log,0x8B82,name+" link")
    if name.endswith("_screen"):verify_shutter(program,name)
    delete_program(program);delete_shader(v);delete_shader(f)
    print("PASS",name)
print(len(programs),"actual shader variants compiled and linked (software GLES3)")
