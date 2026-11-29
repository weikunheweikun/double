let cachedInput=null,cachedOutput=null;
self.spatialPoint=function(raw){
  if(raw===cachedInput) return cachedOutput;
  const result=SmashMD.point(JSON.parse(raw));
  cachedInput=raw;
  cachedOutput=JSON.stringify(result,(key,value)=>typeof value==='number' && !Number.isInteger(value)?Math.round(value*1e6)/1e6:value);
  return cachedOutput;
};
