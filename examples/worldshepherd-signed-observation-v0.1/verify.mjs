import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';
const dir=process.argv[2];
assert.ok(dir, 'Usage: node verify.mjs <extracted-archive>/frozen');
const read=name=>readFileSync(join(dir,name));
const obj=name=>JSON.parse(read(name).toString('utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// The manifest is pinned separately from the supplied case table. This is a
// verifier of this exact fixture, not a generic untrusted-envelope parser.
const pinned={
  "attempt.json": "05431728c1b8c09f98560c56f23716056b6f154c8cd48c28a3fb3bc94cd96b2d",
  "cases.json": "0c7170309d163e13543d992e2cb9b2339b105adc2095c84821182565259fcd84",
  "claim.json": "f89beb6399e6c1a414efc71b1d469502809aa8763daacdf3c5a0d60cd1e460ef",
  "expectation.json": "58745ad792795b1c9285d0c76e8b446cb86fd03cf4b21c7c8f0973d52c3488a4",
  "match.raw": "c09da94f6a42f05a32e3450594baa261a12a4ff53b301e764ce6172290b0cc15",
  "match.receipt.json": "b5e19faf55ff884ea3d532e674d468885f02add70fe55e8bb9fc9f7e30bd27e0",
  "mismatch.raw": "456efa9c6789a1d5cf2dee215a87013d69a829567b27e6dd77fe8e1a92865683",
  "mismatch.receipt.json": "23a0819d0492a1fe765d835be917a191ff592a6fae609a1fd74cfc8da36a4637",
  "oldgen.json": "6e6c9e37ef4d2cd9a473ab9c72d58a361b5eda18af58721b7f0619e326cdf961",
  "public-key.bin": "9624067b785192325b85e544c557cc9ace21ce66a49ec55c35822b44198d2114",
  "readerror.receipt.json": "616e5e83aa5d6dd2ad39021a7d9ad55061660bc4edc90f9548ba4550720e96de",
  "tampered.receipt.json": "5ff01c2422062a0d53efd8d0f632d14cc553784256297f8b2c9f390fecb1f2d7",
  "wrong-key.bin": "719ac2b6bca8d2a8c684e950fb02908fef060c98c567f505a4bb3cf7ae574cde"
};
assert.deepEqual(readdirSync(dir).sort(),Object.keys(pinned).sort(),'unexpected or missing fixture file');
for(const [name,digest] of Object.entries(pinned))assert.equal(sha(read(name)),digest,'fixture integrity: '+name);
function canon(value){
 if(value===null||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='string'){assert.match(value,/^[\x00-\x7f]*$/);return JSON.stringify(value);}
 if(typeof value==='number'){assert.ok(Number.isSafeInteger(value));return JSON.stringify(value);}
 assert.equal(typeof value,'object');assert.ok(!Array.isArray(value));
 return '{'+Object.keys(value).sort().map(k=>canon(k)+':'+canon(value[k])).join(',')+'}';
}
function derive(rec, claimName, keyName){
 if(rec===null)return {disposition:'NOT_RUN_OR_UNOBSERVED',signature:'absent'};
 const claimBytes=read(claimName), claim=JSON.parse(claimBytes),{payload,signature}=obj(rec);
 assert.deepEqual(Buffer.from(canon(claim),'ascii'),claimBytes);
 const keyBytes=read(keyName);assert.equal(keyBytes.length,32);
 const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),keyBytes]),format:'der',type:'spki'});
 const sig=Buffer.from(signature,'base64'); assert.equal(sig.length,64);assert.equal(sig.toString('base64'),signature);
 if(!verify(null,Buffer.from(canon(payload),'ascii'),key,sig))return {disposition:'INVALID_SIGNATURE',signature:'invalid'};
 const mismatches=['attempt','generation','target','expectation'].filter(field=>payload[field]!==claim[field]);
 if(payload.claim_sha256!==sha(claimBytes)) mismatches.push('claim_sha256');
 if(payload.verifier_role!=='independent_reader') mismatches.push('verifier_role');
 if(mismatches.length)return {disposition:'BINDING_MISMATCH',signature:'valid',mismatches};
 return {disposition:payload.result,signature:'valid'};
}
const results=[];
assert.equal(obj('cases.json').length,9);
for(const [name,rec,claim,key,expected] of obj('cases.json')){
 const result=derive(rec,claim,key);
 assert.equal(result.disposition,expected,name);
 results.push({name,...result});
}
const claim=obj('claim.json');const rawChecks=[];
for(const name of ['match','mismatch']){
 const raw=read(name+'.raw'),payload=obj(name+'.receipt.json').payload;
 assert.equal(sha(raw),payload.observed_sha256);assert.equal(raw.length,payload.observed_len);
 const result=raw.equals(Buffer.from(claim.expectation,'ascii'))?'MATCH':'MISMATCH';
 assert.equal(result,payload.result);
 rawChecks.push({name,bytes:raw.length,sha256:sha(raw),result});
}
const err=obj('readerror.receipt.json').payload;
assert.equal(err.observed_sha256,null);assert.equal(err.observed_len,null);assert.equal(err.result,'READ_ERROR');
assert.equal(obj('cases.json').find(c=>c[0]==='unobserved')[1],null);
rawChecks.push({name:'signed read error',observed_sha256:null,observed_len:null});
console.log(JSON.stringify({results,rawChecks,claimDigest:sha(read('claim.json'))},null,2));
