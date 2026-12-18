// Explicit synthetic source. It is not a medical measurement or a real driver.
const crypto=require('crypto');
function measurement(){return Buffer.from(JSON.stringify({source:'SIMULATED_SENSOR',clinicalUse:false,sequence:crypto.randomUUID(),capturedAt:new Date().toISOString(),heartRateBpm:72,temperatureC:36.7}));}
module.exports={measurement};
