import { isIP } from 'node:net';

/** Explicitly avoid listening on public interfaces in this separate edition. */
export function lanHostConfig(env:NodeJS.ProcessEnv) {
  const bind=env.LAN_BIND||'127.0.0.1';
  const local=bind==='127.0.0.1';
  const octets=bind.split('.').map(Number);
  const privateIPv4=isIP(bind)===4 &&
    (octets[0]===10 || (octets[0]===172&&octets[1]>=16&&octets[1]<=31) ||
      (octets[0]===192&&octets[1]===168));
  if(!local&&!privateIPv4)throw Error('LAN_BIND must be 127.0.0.1 or the host’s private IPv4 address');
  const cert=env.LAN_TLS_CERT,key=env.LAN_TLS_KEY;
  if(Boolean(cert)!==Boolean(key))throw Error('Provide both LAN_TLS_CERT and LAN_TLS_KEY');
  if(!local&&!cert)throw Error('Hotspot/LAN camera access requires trusted HTTPS. Set LAN_TLS_CERT and LAN_TLS_KEY.');
  const port=Number(env.PORT||3000);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be between 1 and 65535');
  return {bind,port,cert,key,secure:Boolean(cert)};
}

/** Browser clients must originate from the same local room server.
 * Native/local protocol test clients may omit Origin. */
export function sameLanOrigin(origin:string|undefined,host:string|undefined,secure:boolean):boolean {
  if(!origin)return true;
  if(!host)return false;
  try {return new URL(origin).origin===new URL((secure?'https://':'http://')+host).origin;}
  catch {return false;}
}

/** Reject arbitrary Host headers (including DNS-rebinding origins). */
export function validLanHost(host:string|undefined,config:ReturnType<typeof lanHostConfig>):boolean {
  if(!host)return false;
  const proto=config.secure?'https:':'http:';
  const hosts=[config.bind,...(config.bind==='127.0.0.1'?['localhost']:[])];
  return hosts.some(name=>host.toLowerCase()===new URL(`${proto}//${name}:${config.port}`).host);
}
