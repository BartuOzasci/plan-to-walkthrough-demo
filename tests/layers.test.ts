import { describe, expect, it } from 'vitest';
import { matchLayer } from '../src/dxf/layers';

describe('DXF layer roles', () => {
  it('uses the configured layer names first', () => {
    expect(matchLayer('A-DUVAR')).toEqual({ role: 'walls', how: 'name' });
    expect(matchLayer('a-duvar-tarama')?.role).toBe('wallHatch');
  });

  it('recognises common conventions by keyword', () => {
    expect(matchLayer('A-WALL')?.role).toBe('walls');
    expect(matchLayer('A-WALL-PATT')?.role).toBe('wallHatch');
    expect(matchLayer('A-GLAZ')?.role).toBe('windows');
    expect(matchLayer('WINDOWS')?.role).toBe('windows');
    expect(matchLayer('A-FURN')?.role).toBe('furniture');
    expect(matchLayer('KAPILAR')?.role).toBe('doors');
    expect(matchLayer('A-GRID')?.role).toBe('axes');
  });

  it('gives dimensions priority over annotation text', () => {
    expect(matchLayer('A-ANNO-DIMS')?.role).toBe('dimensions');
    expect(matchLayer('A-ANNO-TEXT')?.role).toBe('text');
  });

  it('returns null for unknown layers', () => {
    expect(matchLayer('Defpoints')).toBeNull();
  });
});
