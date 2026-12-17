#!/usr/bin/env python3
"""Finds an NDI source by name fragment, receives a few frames and writes the last one as a PNG.
Usage: ndi_probe.py [name-fragment] [out.png]   (needs libndi from NDI Tools; Pillow optional for PNG)"""
import ctypes as C, sys, time, glob, os, struct, zlib

frag = sys.argv[1] if len(sys.argv) > 1 else "CHURCHSCREENS"
out = sys.argv[2] if len(sys.argv) > 2 else "ndi-frame.png"
cands = [os.environ.get("CHURCHSCREENS_NDI_LIB", ""), "/usr/local/lib/libndi.dylib"] + glob.glob("/Applications/*.app/Contents/Frameworks/libndi.dylib")
lib = next((C.CDLL(p) for p in cands if p and os.path.exists(p)), None)
if not lib: sys.exit("libndi not found")

class Find(C.Structure): _fields_ = [("show_local", C.c_bool), ("groups", C.c_char_p), ("extra_ips", C.c_char_p)]
class Source(C.Structure): _fields_ = [("name", C.c_char_p), ("url", C.c_char_p)]
class RecvCreate(C.Structure): _fields_ = [("source", Source), ("color_format", C.c_int), ("bandwidth", C.c_int), ("allow_fields", C.c_bool), ("name", C.c_char_p)]
class Video(C.Structure): _fields_ = [("xres", C.c_int), ("yres", C.c_int), ("fourcc", C.c_uint), ("fr_n", C.c_int), ("fr_d", C.c_int), ("aspect", C.c_float), ("fmt", C.c_int), ("timecode", C.c_int64), ("data", C.c_void_p), ("stride", C.c_int), ("meta", C.c_char_p), ("timestamp", C.c_int64)]

lib.NDIlib_initialize.restype = C.c_bool
lib.NDIlib_find_create_v2.restype = C.c_void_p; lib.NDIlib_find_create_v2.argtypes = [C.POINTER(Find)]
lib.NDIlib_find_get_current_sources.restype = C.POINTER(Source); lib.NDIlib_find_get_current_sources.argtypes = [C.c_void_p, C.POINTER(C.c_uint)]
lib.NDIlib_recv_create_v3.restype = C.c_void_p; lib.NDIlib_recv_create_v3.argtypes = [C.POINTER(RecvCreate)]
lib.NDIlib_recv_capture_v2.restype = C.c_int; lib.NDIlib_recv_capture_v2.argtypes = [C.c_void_p, C.POINTER(Video), C.c_void_p, C.c_void_p, C.c_uint]
lib.NDIlib_recv_free_video_v2.argtypes = [C.c_void_p, C.POINTER(Video)]
class Audio(C.Structure): _fields_ = [("rate", C.c_int), ("ch", C.c_int), ("n", C.c_int), ("timecode", C.c_int64), ("data", C.c_void_p), ("stride", C.c_int), ("meta", C.c_char_p), ("timestamp", C.c_int64)]
lib.NDIlib_recv_capture_v2.argtypes = [C.c_void_p, C.POINTER(Video), C.POINTER(Audio), C.c_void_p, C.c_uint]
lib.NDIlib_recv_free_audio_v2.argtypes = [C.c_void_p, C.POINTER(Audio)]
assert lib.NDIlib_initialize()
finder = lib.NDIlib_find_create_v2(C.byref(Find(True, None, os.environ.get("NDI_EXTRA_IPS", "127.0.0.1").encode())))
found = None
for _ in range(20):
    lib.NDIlib_find_wait_for_sources.argtypes = [C.c_void_p, C.c_uint]; lib.NDIlib_find_wait_for_sources(finder, 1000)
    n = C.c_uint(0); srcs = lib.NDIlib_find_get_current_sources(finder, C.byref(n))
    names = [srcs[i].name.decode() for i in range(n.value)]
    print("sources:", names)
    m = [i for i in range(n.value) if frag.lower() in names[i].lower()]
    if m: found = srcs[m[0]]; break
if not found: sys.exit("source not found")
cfg = RecvCreate(Source(found.name, found.url), 0, 100, False, b"cs-probe")   # 0 = BGRX_BGRA, 100 = highest bandwidth
rx = lib.NDIlib_recv_create_v3(C.byref(cfg))
v = Video(); a = Audio(); asamples = 0; apeak = 0.0; got = 0; w = h = 0; buf = None; t0 = time.time()
while time.time() - t0 < 10 and got < 20:
    t = lib.NDIlib_recv_capture_v2(rx, C.byref(v), C.byref(a), None, 1000)
    if t == 2:  # audio (32-bit float planar)
        fl = (C.c_float * a.n).from_address(a.data); asamples += a.n; apeak = max(apeak, max(abs(x) for x in fl)); lib.NDIlib_recv_free_audio_v2(rx, C.byref(a))
    if t == 1:  # video
        w, h = v.xres, v.yres
        buf = C.string_at(v.data, v.stride * h); stride = v.stride; fr = (v.fr_n, v.fr_d); got += 1
        lib.NDIlib_recv_free_video_v2(rx, C.byref(v))
print(f"audio: {asamples} samples, peak {apeak:.3f}")
print(f"received {got} frames, {w}x{h}, {fr[0]/fr[1] if got else 0:.2f} fps, in {time.time()-t0:.1f}s")
if not got: sys.exit(1)
# BGRA -> RGB PNG without Pillow
raw = bytearray()
for y in range(h):
    raw.append(0); row = buf[y*stride:y*stride + w*4]
    raw += bytes(b for x in range(w) for b in (row[x*4+2], row[x*4+1], row[x*4]))
def chunk(t, d): c = struct.pack(">I", len(d)) + t + d; return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
open(out, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 3)) + chunk(b"IEND", b""))
print("wrote", out)
