import { describe, expect, it } from 'vitest';
import { buildingOf, congressOf, toEvent, type Meeting } from '../adapters/civic/hearings.ts';

const NOW = Date.parse('2026-12-10T14:00:00Z');
const meeting = (o: Partial<Meeting> = {}): Meeting => ({
  eventId: '119606', chamber: 'House', date: '2026-12-10T15:00:00Z', meetingStatus: 'Scheduled', type: 'Hearing',
  title: '“The Hidden Chokepoint: China’s Dominance in Pharmaceuticals”',
  location: { building: 'Rayburn House Office Building', room: '2172' }, committees: [{ name: 'House Foreign Affairs' }],
  updateDate: '2026-12-10T12:00:00Z', ...o,
});

describe('congressional hearings', () => {
  it('knows which Congress is sitting', () => {
    expect(congressOf(Date.parse('2026-12-10T00:00:00Z'))).toBe(119);
    expect(congressOf(Date.parse('2025-01-02T12:00:00Z'))).toBe(118);
    expect(congressOf(Date.parse('2025-01-03T12:00:00Z'))).toBe(119);
    expect(congressOf(Date.parse('2027-02-01T00:00:00Z'))).toBe(120);
  });

  it('pins a hearing to its building, with committee and room, and drops the title quotes', () => {
    const e = toEvent(meeting(), NOW)!;
    expect(e.kind).toBe('public-meeting');
    expect(e.title).toBe('The Hidden Chokepoint: China’s Dominance in Pharmaceuticals');
    expect(e.props.venue).toBe('rayburn-hob');
    expect(e.lat).toBeCloseTo(38.8868, 3);
    expect(e.detail).toBe('House Foreign Affairs · Hearing · Room 2172');
    expect(e.basis).toBe('scheduled');
    expect(e.id).toBe('congress-hearings:house:119606');
  });

  it('reads the Capitol and the Visitor Center from the ways Congress.gov writes them', () => {
    expect(buildingOf({ building: 'Capitol', room: 'H-313' })).toBe('United States Capitol');
    expect(buildingOf({ building: 'Capitol (Senate side)', room: '216' })).toBe('United States Capitol');
    expect(buildingOf({ building: 'Capitol', room: 'HVC 210' })).toBe('Capitol Visitor Center');
    expect(buildingOf({ building: 'Capitol Visitor Center (Senate side', room: '217' })).toBe('Capitol Visitor Center');
    expect(toEvent(meeting({ location: { building: 'Capitol', room: '-----' } }), NOW)!.props.venue).toBe('us-capitol');
    expect(toEvent(meeting({ location: { building: 'Capitol', room: '-----' } }), NOW)!.detail).not.toContain('Room');
  });

  it('leaves cancelled, postponed, undated and far-off meetings off the map', () => {
    expect(toEvent(meeting({ meetingStatus: 'Cancelled' }), NOW)).toBeNull();
    expect(toEvent(meeting({ meetingStatus: 'Postponed' }), NOW)).toBeNull();
    expect(toEvent(meeting({ date: undefined }), NOW)).toBeNull();
    expect(toEvent(meeting({ date: '2026-12-25T15:00:00Z' }), NOW)).toBeNull();
    expect(toEvent(meeting({ date: '2026-12-09T15:00:00Z' }), NOW)).toBeNull();
  });

  it('keeps a field hearing away from the Hill, without a pin', () => {
    const e = toEvent(meeting({ location: { building: 'Sioux Falls Convention Center', room: '' } }), NOW)!;
    expect(e.lat).toBeUndefined();
    expect(e.place).toBe('Sioux Falls Convention Center');
  });

  it('marks a closed session as low-key and says when it moved', () => {
    expect(toEvent(meeting({ type: 'Closed Hearing' }), NOW)!.severity).toBe(0);
    expect(toEvent(meeting({ meetingStatus: 'Rescheduled' }), NOW)!.detail).toContain('rescheduled');
  });
});
