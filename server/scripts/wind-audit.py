"""Temporary: how do wind sources compare right now, and what do the NDFD files look like?"""
import urllib.request as U, json, math, datetime as D, re, sys, time
import eccodes as ec
H={'User-Agent':'dive-fish-app wind audit'}
def get(u,t=40):
    for i in range(2):
        try: return U.urlopen(U.Request(u,headers=H),timeout=t).read()
        except Exception as e: err=e; time.sleep(2)
    print('FAIL',u[:140],err); return None
now=D.datetime.now(D.timezone.utc).replace(minute=0,second=0,microsecond=0)
iso=now.strftime('%Y-%m-%dT%H:%M:%SZ'); print('hour',iso)
ST=dict(PHOG=(20.8925,-156.437),KLIH1=(20.895,-156.477),PHLI=(21.984,-159.341),NWWH1=(21.954,-159.356),PHNL=(21.3275,-157.943),PHNG=(21.454,-157.766),MOKH1=(21.433,-157.79),BELH1=(21.367,-157.717),PHMK=(21.15,-157.1),PHKO=(19.741,-156.05),PHTO=(19.722,-155.056),KWHH1=(20.037,-155.829),PHNY=(20.786,-156.951),P36=(20.79,-156.514))
SEA=dict(ref=(22.5,-158.222),kauaiCh=(21.8,-158.7),oahuN=(21.9,-157.9),molokaiCh=(21.2,-157.5),pailolo=(21.05,-156.75),maalaea=(20.75,-156.5),alenuihaha=(20.4,-156.1),mauiN=(21.2,-156.3),konaLee=(19.5,-156.3),hiloE=(19.8,-154.7),kaulaS=(21.4,-160.0),farS=(18.5,-157.5),farNE=(22.5,-155.0))
P={**ST,**SEA}; R={k:{} for k in P}
dirn=lambda u,v:round((math.degrees(math.atan2(-u,-v)))%360)
def wrf(ds,tag):
    b='[(%s)][(18):1:(23)][(-161):1:(-154)]'%iso if ds=='wrf_hi' else '[(%s)][(20.25):1:(21.85)][(-159.05):1:(-155.7)]'%iso
    d=get('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/%s.csv?Uwind%s,Vwind%s'%(ds,U.quote(b,safe='()'),U.quote(b,safe='()')))
    if not d:return
    rows=[[float(x) for x in l.split(',')[1:]] for l in d.decode().splitlines()[2:]]
    for k,(a,o) in P.items():
        r=min(rows,key=lambda r:(r[0]-a)**2+(r[1]-o)**2)
        if abs(r[0]-a)<.06 and abs(r[1]-o)<.06: R[k][tag]='%.0f@%d'%(math.hypot(r[2],r[3])*2.23694,dirn(r[2],r[3]))
for gid in ('hi','mo'):
    d=get('https://dive-fish-application-server.vercel.app/api/wind?grid=%s&t=%s'%(gid,now.strftime('%Y-%m-%dT%H:00:00.000Z')))
    G=d and json.loads(d).get('grid')
    print('live map grid',gid,G and G['time'])
    for k,(a,o) in P.items():
        if not G: break
        r=round((a-G['lat0'])/G['dLat']);c=round((o-G['lon0'])/G['dLon'])
        if 0<=r<G['rows'] and 0<=c<G['cols']:
            u=G['u'][r*G['cols']+c];v=G['v'][r*G['cols']+c]
            if u is not None: R[k]['map-'+gid]='%.0f@%d'%(math.hypot(u,v)/10,dirn(u,v))
f=lambda q:None if q is None or q.get('value') is None else q['value']*.621371
for s in ST:
    d=get('https://api.weather.gov/stations/%s/observations?limit=4'%s,15)
    if d:
        for x in json.loads(d)['features']:
            p=x['properties']; w=f(p['windSpeed'])
            if w is not None: R[s]['obs']='%.0f@%s %s'%(w,p['windDirection']['value'],p['timestamp'][11:16]); break
def grib(data,tag,fn,when=None):
    """read every message, sample points"""
    i=0;n=0;open('/tmp/g','wb').write(data)
    with open('/tmp/g','rb') as fh:
        while True:
            g=ec.codes_grib_new_from_file(fh)
            if g is None:break
            
            def k(q):
                try: return ec.codes_get(g,q,ktype=str)
                except Exception: return '-'
            vt=k('validityDate')+k('validityTime').zfill(4)
            if n<2 or n==8: print(tag,n,{q:k(q) for q in ['shortName','units','dataDate','dataTime','validityDate','validityTime','gridType','Ni','Nj','dataRepresentationTemplateNumber','orderOfSpatialDifferencing','numberOfMissing','totalLength','bitsPerValue','typeOfLevel','level']})
            if fn(k('shortName'),vt):
                for p,(a,o) in P.items():
                    try:
                        q=ec.codes_grib_find_nearest(g,a,o)[0]
                        if q.distance<30: R[p].setdefault(tag+':'+k('shortName'),round(q.value,1))
                    except Exception as e: R[p][tag]='err'
            n+=1; ec.codes_release(g)
    print(tag,'messages',n,'bytes',len(data))
import base64
def dump(name,d):
    # first message only (WMO header and all), as base64, to test our own reader against eccodes
    i=d.index(b'GRIB'); n=int.from_bytes(d[i+8:i+16],'big'); b=base64.b64encode(d[max(0,i-60):i+n]).decode()
    for j in range(0,len(b),3000): print('B64',name,b[j:j+3000])
    g=ec.codes_new_from_message(d[i:i+n]); v=ec.codes_get_values(g)
    print('VAL',name,len(v),[round(float(x),3) for x in v[::4801]],{q:ec.codes_get(g,q) for q in ['latitudeOfFirstGridPointInDegrees','longitudeOfFirstGridPointInDegrees','latitudeOfLastGridPointInDegrees','longitudeOfLastGridPointInDegrees','scanningMode']})
nd='https://tgftp.nws.noaa.gov/SL.us008001/ST.opnl/DF.gr2/DC.ndfd/AR.hawaii/'
ix=get(nd+'VP.001-003/')
for e in ['wspd','wdir','wgust']:
    d=get(nd+'VP.001-003/ds.%s.bin'%e)
    if d:
        T=[]
        def fn(s,vt): 
            T.append(vt); return abs((D.datetime.strptime(vt,'%Y%m%d%H%M').replace(tzinfo=D.timezone.utc)-now).total_seconds())<=10800
        grib(d,'ndfd',fn); dump(e,d)
ix=get('https://tgftp.nws.noaa.gov/SL.us008001/ST.opnl/DF.gr2/DC.ndgd/GT.rtma/AR.hawaii/RT.%02d/'%(now.hour))
for e in ['wspd','wdir','wgust']:
  for h in (0,1,2):
    d=get('https://tgftp.nws.noaa.gov/SL.us008001/ST.opnl/DF.gr2/DC.ndgd/GT.rtma/AR.hawaii/RT.%02d/ds.%s.bin'%((now.hour-h)%24,e))
    if d: grib(d,'rtma-%d'%h,lambda s,v:True); dump('rtma-'+e,d); break
for k in P: print(k.ljust(11),json.dumps(R[k]))
