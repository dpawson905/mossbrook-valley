/** All sea colours here are authored in display space. */
const weather = `
uniform float time;
uniform float storm;
uniform float land;
uniform float wall;
varying vec3 vWorld;

float hash(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 i=floor(p);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float billows(vec2 p){
    return .53*noise(p)+.28*noise(p*2.4)+.15*noise(p*5.3)+.04*noise(p*12.);
}
vec3 sunward(){
    return normalize(mix(vec3(.45,.165,.86),vec3(-.7,.34,.8),land));
}
vec3 rim(){
    return mix(mix(vec3(1.,.855,.715),vec3(1.,.92,.76),land),vec3(.44,.55,.63),storm);
}
`;

export const skyVertex = `
varying vec3 vWorld;
void main(){
    vWorld=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
}`;
export const skyFragment =
    weather +
    `
void main(){
    vec3 dir=normalize(vWorld-cameraPosition);
    float h=max(0.,dir.y);
    float glow=clamp(dot(sunward(),dir),0.,1.);
    vec3 low=rim();
    vec3 high=mix(mix(vec3(.15,.65,.84),vec3(.29,.75,.92),land),vec3(.09,.16,.32),storm);
    vec3 tint=mix(low,high,pow(smoothstep(-.035,.52,h),.62));
    tint+=vec3(.19,.16,.08)*pow(glow,8.)*(1.-storm);
    tint+=vec3(.4,.34,.24)*pow(glow,145.)*(1.-storm);
    float sun=smoothstep(.996,.9967,glow);
    tint=mix(tint,vec3(1.,1.,.85),sun*(1.-storm));
    vec2 uv=dir.xz/(h+.12)*1.55+vec2(-.084,.021)*time;
    float cloud=billows(uv)+.28*storm;
    float cloudEdge=smoothstep(.47,.53,cloud);
    float light=smoothstep(.53,.86,cloud);
    vec3 fleece=mix(vec3(1.,.98,.85),vec3(.91,.77,.73),light);
    fleece=mix(fleece,mix(vec3(.38,.46,.6),vec3(.14,.2,.33),light),storm);
    tint=mix(tint,fleece,cloudEdge*smoothstep(.0,.11,h)*.96);
    gl_FragColor=vec4(tint,1.);
}`;

const waves = `
float heightAt(vec2 p){
    float u=p.y+time*(2.3-land*2.3);
    float swell=sin(.61*u-.14*p.x+.4*time);
    float crossSea=sin(.9*p.x+.32*u-time*.5);
    float water=(swell*.59+crossSea*.3+sin(.4*p.x+1.37*u)*.11);
    float roll=exp(-.037*pow(abs(p.y-6.+wall*9.+.16*p.x),2.));
    float beach=.055*sin(p.y*2.-time*1.65)+.084*cos(p.x*.57-p.y*.93+time*1.4);
    return mix((.22+storm*.87)*water+wall*roll*3.2,beach,land);
}`;
export const waterVertex =
    weather +
    waves +
    `
void main(){
    vWorld=(modelMatrix*vec4(position,1.)).xyz;
    vWorld.y+=heightAt(vWorld.xz);
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
}`;

export const waterFragment =
    weather +
    `
void main(){
    vec2 p=vWorld.xz;
    float d=distance(cameraPosition,vWorld);
    vec3 eye=normalize(cameraPosition-vWorld);
    vec2 uv=p+vec2(-time*.12,(1.-land)*time*2.25);
    float fleck=noise(uv*vec2(1.96,4.2)+time*.75);
    float wobble=billows(uv*vec2(.71,1.1)+fleck*.1);
    vec3 n=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
    if(n.y<0.)n=-n;
    n=normalize(n+vec3(fleck-.5,0.,wobble-.5)*.21);
    vec3 reflected=reflect(-eye,n);
    float fresnel=pow(1.-clamp(dot(n,eye),0.,1.),3.);
    float light=max(0.,dot(sunward(),reflected));
    float swell=smoothstep(-.3,.4+storm*.5,vWorld.y);
    vec3 sea=mix(vec3(.035,.46,.61),vec3(.08,.71,.72),swell*.85+wobble*.15);
    vec3 rough=mix(vec3(.038,.105,.23),vec3(.16,.49,.56),swell*.7+wobble*.28);
    vec3 base=mix(sea,rough,storm);
    vec3 sky=mix(vec3(.6,.8,.87),vec3(.38,.52,.63),storm);
    base=mix(base,sky,min(.84,fresnel+.11));
    base+=vec3(.82,.57,.28)*(1.-storm)*(pow(light,32.)*.55+smoothstep(.992,.998,light)*.93);
    float sunflecks=smoothstep(.79,.82,wobble)*smoothstep(.53,.87,fleck);
    base+=vec3(.68,.71,.59)*sunflecks;
    float wake=abs(abs(p.x)-max(.1,1.27+(2.6-p.y)*.32));
    float track=1.-smoothstep(.0,.38+fleck*.72,wake);
    float behind=(1.-smoothstep(2.,4.2,p.y))*smoothstep(-17.,-4.,p.y);
    float froth=track*behind*(1.-land)*smoothstep(.32,.62,wobble);
    float shoal=1.-smoothstep(.2,2.1,p.y-1.+.55*sin(p.x*.95)-vWorld.y*9.);
    float surf=shoal*smoothstep(.3,.7,wobble+.2*fleck);
    base=mix(base,vec3(.42,.85,.77),land*shoal);
    float crest=smoothstep(.54,.95,vWorld.y+.38*wobble)*storm;
    float lightFoam=max(land*surf,max(froth,crest*smoothstep(.3,.54,wobble)));
    base=mix(base,mix(vec3(.98,1.,.97),vec3(.68,.82,.9),storm),lightFoam);
    float hull=1.-smoothstep(.52,1.3,length((p-vec2(.6,-.45))*vec2(.37,.22)));
    base*=1.-.31*hull*(1.-land);
    float haze=smoothstep(14.,69.-storm*30.,d);
    gl_FragColor=vec4(mix(base,rim(),haze),1.);
}`;
