import {expect,test} from 'bun:test';
import {lanHostConfig,validLanHost,sameLanOrigin} from '../src/server/lanConfig.ts';
test('default private preview binds loopback; no certificate needed for local testing',()=>{
 const config=lanHostConfig({});
 expect(config.bind).toBe('127.0.0.1');expect(config.secure).toBe(false);
 expect(validLanHost('127.0.0.1:3000',config)).toBe(true);
 expect(validLanHost('localhost:3000',config)).toBe(true);
 expect(validLanHost('other.example:3000',config)).toBe(false);
});
test('LAN binds only private IPv4 with both certificate paths; no public listener',()=>{
 for(const bind of ['0.0.0.0','8.8.8.8','::','example.com','172.32.0.1','169.254.1.1'])
  expect(()=>lanHostConfig({LAN_BIND:bind,LAN_TLS_CERT:'cert',LAN_TLS_KEY:'key'})).toThrow();
 expect(()=>lanHostConfig({LAN_BIND:'192.168.2.4'})).toThrow();
 expect(()=>lanHostConfig({LAN_TLS_CERT:'cert'})).toThrow();
 expect(()=>lanHostConfig({PORT:'-1'})).toThrow();
 const config=lanHostConfig({LAN_BIND:'192.168.2.4',LAN_TLS_CERT:'cert',LAN_TLS_KEY:'key',PORT:'443'});
 expect(config.secure).toBe(true);expect(validLanHost('192.168.2.4',config)).toBe(true);
 expect(validLanHost('public.example',config)).toBe(false);
});
test('browser socket origin must match host and transport; native protocol clients can omit Origin',()=>{
 expect(sameLanOrigin('https://192.168.2.4:3000','192.168.2.4:3000',true)).toBe(true);
 expect(sameLanOrigin('http://192.168.2.4:3000','192.168.2.4:3000',true)).toBe(false);
 expect(sameLanOrigin('https://evil.example','192.168.2.4:3000',true)).toBe(false);
 expect(sameLanOrigin('null','192.168.2.4:3000',true)).toBe(false);
 expect(sameLanOrigin(undefined,'192.168.2.4:3000',true)).toBe(true);
});
