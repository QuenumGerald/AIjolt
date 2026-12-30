#!/usr/bin/env python3
"""Klieg compact editorial 60fps renderer. Source credit belongs in caption."""
import json, math, sys, subprocess, re
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
D=Path(sys.argv[1]); OUT=Path(sys.argv[2]); data=json.loads(D.read_text())
if data.get('schema')!=1 or data.get('quality')!='official_source':raise ValueError('Documented dataset required')
entities={e['id']:e for e in data['entities']};series=data['series'];years=[p['year'] for p in series];values={p['year']:p['values'] for p in series}
reveal=data.get('mode')=='reveal'
if len(entities)<10 or (not reveal and len(years)<2) or years!=list(range(years[0],years[-1]+1)) or any(set(p['values'])!=set(entities) or any(type(v) not in (int,float) or not math.isfinite(v) or v<0 for v in p['values'].values()) for p in series):raise ValueError('Incomplete series')
if len(set(years))!=len(years):raise ValueError('Duplicate years')
rank={y:list(data['ranking']) if reveal else sorted(entities,key=lambda c:(-values[y][c],c)) for y in years}
if any(max(values[y].values())<=0 for y in years):raise ValueError('Degenerate ranking')
PAPER='#faf8f3'; INK='#242b33'; MUTED='#626970'; LINE='#dad6cf'; RED='#ad3e38';ORANGE='#cb7729';OTHER='#557991'
W,H=720,840;fps=60;duration=36;frames=fps*duration
F='/usr/share/fonts/truetype/freefont/FreeSans.ttf';B='/usr/share/fonts/truetype/freefont/FreeSansBold.ttf';SB='/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf';E='/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf'
@lru_cache(maxsize=100)
def font(s,b=False,serif=False):return ImageFont.truetype(SB if serif else B if b else F,s,layout_engine=ImageFont.Layout.BASIC)
flags={}
for c in set(c for y in years for c in rank[y][:12]):
 iso=entities[c].get('iso2','');
 if not re.fullmatch('[A-Z]{2}',iso):continue
 emoji=''.join(chr(0x1f1e6+ord(k)-65) for k in iso)
 im=Image.new('RGBA',(170,150));ImageDraw.Draw(im).text((0,0),emoji,font=ImageFont.truetype(E,109),embedded_color=True);bb=im.getbbox()
 if bb:flags[c]=im.crop(bb).resize((33,25),Image.Resampling.LANCZOS)
start,end=years[0],years[-1];lead0,lead1=rank[start][0],rank[end][0];secondary=rank[end][1]
story=data.get('story')
if not reveal and data.get('renderVersion',0)>=2:
 if not story or story.get('type') not in ('lead-change','comeback') or story.get('id') not in entities:raise ValueError('Validated race story required')
if story and story.get('type')=='comeback':
 climber=story['id'];highlight={lead1:RED,climber:ORANGE}
elif story and story.get('type')=='lead-change':
 highlight={story['from']:RED,story['id']:ORANGE}
else:
 highlight={lead0:RED,lead1:ORANGE} if lead0!=lead1 else {lead1:ORANGE,secondary:RED}

def fmt(v):
 form=data['format'];prefix='$' if form in ('usd','intl') else ''
 if form=='percent':return f'{v:.1f}%'
 if form=='years':return f'{v:.1f}y'
 if v>=1e12:return f'{prefix}{v/1e12:.2f}tn'
 if v>=1e9:return f'{prefix}{v/1e9:.2f}bn'
 if v>=1e6:return f'{prefix}{v/1e6:.1f}m'
 if v>=1000:return f'{prefix}{v:,.0f}'
 return f'{prefix}{v:.1f}' if form=='decimal' else f'{prefix}{v:.0f}'
@lru_cache(maxsize=16384)
def fit_text(text,size,width,serif=False,bold=True,minimum=12):
 while size>minimum and font(size,bold,serif).getlength(text)>width:size-=1
 return font(size,bold,serif)
def fit(draw,text,size,width,serif=False,bold=True,minimum=12):return fit_text(text,size,width,serif,bold,minimum)
# A minimum-size label still must fit its column. The full entity name stays
# in source JSON and the final story; only the narrow chart label is shortened.
@lru_cache(maxsize=16384)
def chart_label(label,width):
 aliases={'St. Vincent and the Grenadines':'St Vincent & Gren.','Bahamas, The':'Bahamas','Gambia, The':'Gambia','St. Kitts and Nevis':'St Kitts & Nevis','Micronesia, Fed. Sts.':'Micronesia','Virgin Islands (U.S.)':'US Virgin Is.','British Virgin Islands':'British Virgin Is.','Turks and Caicos Islands':'Turks & Caicos','Congo, Dem. Rep.':'DR Congo','Congo, Rep.':'Congo'}
 label=aliases.get(label,label)
 f=fit_text(label,21,width)
 if f.getlength(label)<=width:return label,f
 original=label
 while label and f.getlength(label+'…')>width:label=label[:-1]
 return (label.rstrip()+'…' if label else original[:1]),f

base=Image.new('RGB',(W,H),PAPER);d=ImageDraw.Draw(base)
title=data['title'];d.text((30,23),title,font=fit(d,title,33,660,True),fill=INK)
sub=f"{data['metric']}, {start}" if reveal else f"{data['metric']}, {start}–{end}";d.text((31,72),sub,font=fit(d,sub,18,660,bold=False),fill=MUTED)
d.line((30,160,690,160),fill=LINE,width=1);rowh=52;starty=166;bx=185;barw=397;d.line((bx,166,bx,688),fill=LINE,width=1);d.line((30,699,690,699),fill=INK,width=1)
d.text((30,814),str(start),font=font(13),fill=MUTED);d.text((690,814),str(end),font=font(13),fill=MUTED,anchor='ra')
def smooth(x):return x*x*(3-2*x)
def lerp(a,b,t):return a+(b-a)*t

def reveal_frame(i):
 t=i/fps;prog=max(0,min(1,(t-.75)/(duration-2.5)));im=base.copy();d=ImageDraw.Draw(im);d.text((30,101),str(start),font=font(64,True),fill=INK,anchor='lt');d.text((690,127),'TOP 10',font=font(13,True),fill=MUTED,anchor='ra');full=rank[start];maxv=max(values[start].values());step=prog*10
 for idx,c in enumerate(full):
  yy=starty+idx*rowh;v=values[start][c];amount=max(0,min(1,step-(9-idx)));shown=amount>0
  if not shown:
   d.text((30,yy+7),f'{idx+1:02d}',font=font(16,True),fill=MUTED);d.line((72,yy+19,580,yy+19),fill=LINE,width=1);continue
  x=bx+max(2,round(barw*v/maxv*smooth(amount)));fill=ORANGE if idx==0 else OTHER;d.rectangle((bx,yy+4,x,yy+35),fill=fill)
  if c in flags:im.paste(flags[c],(30,yy+6),flags[c]);d=ImageDraw.Draw(im)
  lx=72 if c in flags else 30;label,label_font=chart_label(entities[c]['name'],bx-lx-8);d.text((lx,yy+7),label,font=label_font,fill=INK)
  vtext=entities[c].get('label',fmt(v));d.text((x+10,yy+7),vtext,font=fit(d,vtext,20,690-x-10),fill=INK)
 winner=full[0];line='Can you guess number one?' if step<9.3 else f'Number one: {entities[winner]["name"]}';detail='The answer is at the end.' if step<9.3 else entities[winner].get('label',fmt(values[start][winner]));d.rectangle((30,719,34,779),fill=ORANGE);d.text((46,716),line,font=fit(d,line,23,640,True),fill=INK);d.text((46,754),detail,font=fit(d,detail,18,640,bold=False),fill=MUTED);d.rectangle((30,800,690,803),fill=LINE);d.rectangle((30,800,30+max(2,round(660*prog)),803),fill=INK);return im

def frame(i):
 if reveal:return reveal_frame(i)
 t=i/fps;prog=max(0,min(1,(t-.75)/(duration-2.5)));exact=start+(end-start)*prog;y=int(exact);n=min(end,y+1);u=exact-y;pos=smooth(u);show=y if u<.5 else n
 r0={c:j for j,c in enumerate(rank[y])};r1={c:j for j,c in enumerate(rank[n])};top=set(rank[y][:11])|set(rank[n][:11]);im=base.copy();d=ImageDraw.Draw(im)
 d.text((30,101),str(show),font=font(64,True),fill=INK,anchor='lt');d.text((690,127),'TOP 10',font=font(13,True),fill=MUTED,anchor='ra')
 vals={c:lerp(values[y][c],values[n][c],u) for c in top};maxv=max(vals.values());rows=[]
 for c in top:
  a=min(r0.get(c,11),11);b=min(r1.get(c,11),11);r=lerp(a,b,pos);v=vals[c]
  if r>=10.001:continue
  rows.append((r,c,v))
 for r,c,v in sorted(rows,reverse=True):
  yy=starty+round(r*rowh)
  if yy+34>693:continue
  x=bx+max(2,round(barw*v/maxv));fill=highlight.get(c,OTHER);d.rectangle((bx,yy+4,x,yy+35),fill=fill)
  if c in flags:im.paste(flags[c],(30,yy+6),flags[c]);d=ImageDraw.Draw(im)
  lx=72 if c in flags else 30;label,label_font=chart_label(entities[c]['name'],bx-lx-8);d.text((lx,yy+7),label,font=label_font,fill=INK)
  vtext=fmt(v);d.text((x+10,yy+7),vtext,font=fit(d,vtext,20,690-x-10),fill=INK)
 leader=max(vals,key=vals.get);runner=sorted(vals,key=vals.get,reverse=True)[1];leadername=entities[leader]['name'];runnername=entities[runner]['name'];accent=highlight.get(leader,OTHER)
 if prog<1:
  line='Who will climb into the top three?' if story and story['type']=='comeback' else 'Who will finish on top?'
  # The animation interpolates values, not additional observations. Avoid
  # claiming the interim interpolated leader was the exact annual leader.
  detail='Watch how the rankings change.'
 elif story and story['type']=='comeback':
  line=f'{entities[story["id"]]["name"]} climbs to #{story["to"]}.'
  detail=f'Rank {story["from"]} → {story["to"]}.'
 else:
  line=f'{leadername} finishes on top.'
  detail=f'{fmt(vals[leader])} vs {fmt(vals[runner])} for {runnername}.'
 d.rectangle((30,719,34,779),fill=accent);d.text((46,716),line,font=fit(d,line,23,640,True),fill=INK);d.text((46,754),detail,font=fit(d,detail,18,640,bold=False),fill=MUTED)
 d.rectangle((30,800,690,803),fill=LINE);d.rectangle((30,800,30+max(2,round(660*prog)),803),fill=INK)
 return im
cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(fps),'-i','-','-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-movflags','+faststart','-threads','4',str(OUT)]
p=subprocess.Popen(cmd,stdin=subprocess.PIPE)
try:
 for i in range(frames):p.stdin.write(frame(i).tobytes())
finally:p.stdin.close()
if p.wait()!=0:raise RuntimeError('Render failed')
if OUT.stat().st_size>200*1024*1024:raise RuntimeError('Oversize media')
