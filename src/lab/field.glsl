#version 300 es
precision highp float;
precision highp int;
uniform vec2 resolution, jitter, pan;
uniform vec3 rightAxis, upAxis, forwardAxis;
uniform float pixel, scale, gap, turn, tilt, exposure;
uniform int iterations, formula, sampleIndex;
uniform sampler2D history;
uniform vec3 base, accent;
out vec4 outputColor;

const vec3 sky = vec3(.038,.045,.056);
const vec3 X = vec3(1,0,0), Y = vec3(0,1,0), Z = vec3(0,0,1);

vec3 minAxis(vec3 t) {
  return t.x < min(t.y,t.z) ? X : (t.y < t.z ? Y : Z);
}

// Jerusalem family. Within [-1,1]^3 each corner cube has half-width a,
// each edge cube b=1-2a. The complement is the union of six rectangular
// channels. Jump to a channel's exit plane, then descend again from the root.
vec3 jerusalem(vec3 ro, vec3 rd) {
  vec3 inv = 1. / rd;
  vec3 near = -ro*inv - abs(inv);
  vec3 far = -ro*inv + abs(inv);
  float t = max(max(near.x, near.y), near.z);
  float stop = min(min(far.x, far.y), far.z);
  if (t >= stop) return sky;
  vec3 axis = minAxis(-near);
  float entry = t;
  float a = (1.-gap)*.5, b = gap, edge = 1.-2.*b;
  float eps = max(0.00000055, pixel*.0007);
  float bounce = 1.;
  for(int step=0;step<112;step++) {
    vec3 p = ro + rd*(t+eps);
    float size = 1.;
    bool solid = true;

    for(int i=0;i<14;i++) {
      if (i>=iterations || size*b < pixel*1.25) break;
      vec3 q=abs(p);
      vec3 side=mix(vec3(-1.),vec3(1.),greaterThanEqual(p,vec3(0.)));
      float low = min(q.x,min(q.y,q.z));
      if(low >= b) {
        p=(p-side*(1.-a))/a;
        size*=a;
        continue;
      }
      vec3 shortAxis = minAxis(q);
      vec3 other = q + shortAxis;
      if(min(other.x,min(other.y,other.z)) >= edge) {
        p=(p-side*(1.-b)*(1.-shortAxis))/b;
        size*=b;
        continue;
      }
      // Every box below is empty and contains the sample. We can safely
      // skip to the farthest of their exits, even at intersecting channels.
      vec3 slope = p * sign(rd);
      vec3 outer = (1.-slope)*abs(inv);
      vec3 small = (b-slope)*abs(inv);
      vec3 large = (edge-slope)*abs(inv);
      float jump = -1.;
      for(int j=0;j<3;j++) {
        if(q[j]>=b) continue;
        for(int k=0;k<3;k++) {
          if(k==j || q[k]>=edge) continue;
          vec3 exits=outer;
          exits[j]=small[j];
          exits[k]=large[k];
          float dt=min(exits.x,min(exits.y,exits.z));
          if(dt>jump) {jump=dt; axis=minAxis(exits);}
        }
      }
      float travel = max(0.,jump)*size;
      bounce *= 1.-.48*smoothstep(.0,.9,travel/size);
      t += travel+eps;
      solid=false;
      break;
    }
    if(solid) {
      vec3 n=-axis*sign(rd);
      vec3 light=normalize(vec3(.05,.84,.57));
      float cavity=(t-entry);
      float shade=(.27+.78*max(0.,dot(n,light))+.09*dot(n,upAxis));
      float ambient = (.22+.78*bounce)*exp(-1.2*cavity);
      vec3 tint=mix(base,accent, .82*axis.x+.18*axis.y+.36*axis.z);
      return tint * shade * (.14+.86*ambient);
    }
    if(t+eps>=stop) return sky;
  }
  return sky;
}

mat2 rot(float a) {return mat2(cos(a),sin(a),-sin(a),cos(a));}

// Inverse maps of contracting similarities. Reflection folds space before the
// next scale and rotation. The same path yields a colour coordinate at no extra trace.
float field(vec3 p, out float trap) {
  mat2 r=rot(turn), s=rot(tilt);
  float unit=1.;
  trap=1.;
  // Box folds and spherical inversion (Tom Lowe's Mandelbox).
  if(formula==3) {
    vec3 seed=p*6.5;
    p=seed;
    float derivative=1.;
    for(int i=0;i<14;i++) {
      if(i>=iterations || dot(p,p)>256.) break;
      p=2.*clamp(p,-1.,1.)-p;
      float stretch=scale/clamp(dot(p,p),gap*gap,1.);
      p.xy=r*p.xy;
      p.yz=s*p.yz;
      p=p*stretch+seed;
      derivative=derivative*stretch+1.;
      trap=min(trap,abs(length(p)-2.)*.3);
    }
    return (length(p)-1.)/(derivative*6.5);
  }
  for(int i=0;i<14;i++) {
    if(i>=iterations || unit<pixel*.36) break;
    if(dot(p,p)>12.) return (length(p)-1.7)*unit;
    if(formula==1) {
      p=abs(p);
      if(p.x<p.y) p.xy=p.yx;
      if(p.y<p.z) p.yz=p.zy;
      if(p.x<p.y) p.xy=p.yx;
      p=p*scale-vec3(1.,gap,.12)*(scale-1.);
    } else {
      if(p.x+p.y<0.) p.xy=-p.yx;
      if(p.x+p.z<0.) p.xz=-p.zx;
      if(p.y+p.z<0.) p.yz=-p.zy;
      p=p*scale-vec3(.68,gap,.68)*(scale-1.);
    }
    p.xy=r*p.xy;
    p.yz=s*p.yz;
    trap=min(trap,abs(p.z));
    unit/=scale;
  }
  return (length(p)-.86)*unit;
}

float dist(vec3 p) {float trap;return field(p,trap);}
vec3 folded(vec3 ro, vec3 rd) {
  float t=0., trap=0.;
  float threshold=pixel*.36;
  for(int i=0;i<128;i++) {
    vec3 p=ro+rd*t;
    float d=field(p,trap);
    if(d<threshold) {
      float e=pixel*.75;
      vec3 normal=vec3(dist(p+X*e)-dist(p-X*e),dist(p+Y*e)-dist(p-Y*e),dist(p+Z*e)-dist(p-Z*e));
      vec3 n=length(normal)<1e-8 ? -rd : normalize(normal);
      vec3 light=normalize(-.6*rightAxis+upAxis-.6*rd);
      float ao=0.;
      for(int j=0;j<5;j++) {
        float h=max(pixel*2.,.002)*exp2(float(j)*1.55);
        ao+=clamp(dist(p+n*h)/h,0.,1.);
      }
      float spec=pow(max(0.,dot(normalize(light-rd),n)),24.);
      vec3 tint=mix(accent,base,smoothstep(.01,.28,trap));
      float diffuse=.43+.66*max(dot(n,light),0.);
      return (tint*diffuse+.25*spec)*(.24+.17*ao)*exp(-float(i)*.007);
    }
    t+=formula==3 ? .8*d : d;
    if(t>6.) break;
  }
  return sky;
}

void main(){
  vec2 xy=(gl_FragCoord.xy+jitter-resolution*.5)*pixel+pan;
  vec3 ro=xy.x*rightAxis+xy.y*upAxis-3.*forwardAxis;
  vec3 color=formula==0 ? jerusalem(ro,forwardAxis) : folded(ro,forwardAxis);
  color=clamp(color*exposure,0.,1.);
  if(sampleIndex>0) color=mix(texelFetch(history,ivec2(gl_FragCoord.xy),0).rgb,color,1./float(sampleIndex+1));
  outputColor=vec4(color,1.);
}
