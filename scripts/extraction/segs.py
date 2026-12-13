import sys, numpy as np
W,H=192,108
raw=np.fromfile(sys.argv[1],dtype=np.uint8)
fps=float(sys.argv[2]); start=float(sys.argv[3])
f=raw.reshape(-1,H,W).astype(np.int16)
d=np.abs(np.diff(f,axis=0)).mean(axis=(1,2))
# segments of stability
segs=[];s=0
for i,v in enumerate(d):
    if v>2.0:
        segs.append((s,i));s=i+1
segs.append((s,len(f)-1))
for a,b in segs:
    print(f"{start+a/fps:.2f}\t{start+b/fps:.2f}\t{(b-a+1)/fps:.2f}")
