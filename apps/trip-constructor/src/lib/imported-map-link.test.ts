import {expect,test} from 'vitest';
import {importedMapLink} from './imported-map-link';

test('directions links provide separate search candidates, never a shared point',()=>{
 const link='https://www.google.com/maps/dir/?api=1&origin=Bangkok+Airport&destination=Silom+Hotel';
 expect(importedMapLink(link,'start')).toBe('https://www.google.com/maps/search/?api=1&query=Bangkok%20Airport');
 expect(importedMapLink(link,'end')).toBe('https://www.google.com/maps/search/?api=1&query=Silom%20Hotel');
 expect(importedMapLink('https://www.google.com/maps/search/?api=1&query=Airport','end')).toBe('');
 expect(importedMapLink('https://example.com/maps/dir/?origin=A&destination=B','end')).toBe('');
});
