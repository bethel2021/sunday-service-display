import {MinistryGroup, ServiceSession} from '../types/roster';
import {formatChineseDateLabel, formatShortSessionName} from '../utils/schedule';
import {createId} from '../utils/storage';

export interface ParsedRosterRole {
  group: 'main' | 'school';
  title: string;
  leader: string;
}

export interface ParsedRosterColumn {
  dateLabel: string;
  serviceDate: string;
  note: string;
  speaker: string;
  roles: ParsedRosterRole[];
}

export interface ParsedRosterResponse {
  churchName: string;
  title: string;
  year: number;
  month: number;
  scripture: string;
  scriptureRef: string;
  columns: ParsedRosterColumn[];
}

export function buildGroupsFromParsedRoles(roles: ParsedRosterRole[]): MinistryGroup[] {
  const mainRoles = roles.filter((r) => r.group !== 'school');
  const schoolRoles = roles.filter((r) => r.group === 'school');

  const groups: MinistryGroup[] = [];
  if (mainRoles.length > 0) {
    groups.push({
      id: 'g-main',
      name: '主日事工岗位',
      subtitle: '请按顺序核对各岗位同工安排并提前到岗',
      roles: mainRoles.map((r) => ({
        id: createId('r'),
        title: r.title.trim(),
        leader: r.leader.trim(),
        members: [],
        note: '',
        status: 'confirmed',
      })),
    });
  }
  if (schoolRoles.length > 0) {
    groups.push({
      id: 'g-sunday-school',
      name: '主日学与团契',
      subtitle: '各班级及团契服事同工安排',
      roles: schoolRoles.map((r) => ({
        id: createId('r'),
        title: r.title.trim(),
        leader: r.leader.trim(),
        members: [],
        note: '',
        status: 'confirmed',
      })),
    });
  }
  return groups;
}

export function buildSessionFromParsedColumn(
  column: ParsedRosterColumn,
  template: ServiceSession
): ServiceSession {
  const hasIso = /^\d{4}-\d{2}-\d{2}$/.test(column.serviceDate);
  const name = hasIso
    ? formatShortSessionName(column.serviceDate)
    : column.dateLabel || template.name;
  const dateLabel = hasIso
    ? formatChineseDateLabel(column.serviceDate)
    : column.dateLabel || template.dateLabel;

  return {
    id: createId('session'),
    name,
    timeRange: template.timeRange,
    location: template.location,
    dateLabel,
    serviceDate: hasIso ? column.serviceDate : template.serviceDate,
    sermonTitle: column.note ? `备注：${column.note}` : '',
    speaker: column.speaker || column.roles.find((r) => r.title === '证道')?.leader || '',
    groups: buildGroupsFromParsedRoles(column.roles),
  };
}
