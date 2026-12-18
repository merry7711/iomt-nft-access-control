const path=require('path'),{Vault}=require('./vault.cjs'),{StorageKeys}=require('../ops/storage-keys.cjs');
// All new writes through this factory automatically check the 30-day policy.
function openVault({runtime,contract,chainId,codeHash}){
 return new Vault({directory:path.join(runtime,'records'),contract,chainId,codeHash,keyStore:new StorageKeys({directory:path.join(runtime,'keys/storage-versions'),legacyFile:path.join(runtime,'keys/storage-v1.dpapi')})});
}
module.exports={openVault};
