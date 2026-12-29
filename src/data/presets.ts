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

/** Verified 2027-01-31 roster extracted from 伯特利教会 2027年1月份主日事工汇总表 */
export const PRESET_JAN_31_ROSTER: ParsedRosterColumn = {
  dateLabel: '1月31日',
  serviceDate: '2027-01-31',
  note: '',
  speaker: '叶来俊',
  roles: [
    {group: 'main', title: '证道', leader: '叶来俊'},
    {group: 'main', title: '司会', leader: '蒋宣恩'},
    {group: 'main', title: '领唱', leader: '李信实、蒋宣恩、周妹、陈思思'},
    {group: 'main', title: '司琴', leader: '陈上好'},
    {group: 'main', title: '司鼓', leader: '李美如'},
    {group: 'main', title: '敬拜祷告', leader: '王晓敏'},
    {group: 'main', title: '纪念祷告', leader: '沈兴精、林雪峰'},
    {group: 'main', title: '献诗', leader: '迦南诗班'},
    {group: 'main', title: '读经', leader: '王恩哲 (赛39)'},
    {group: 'main', title: '音控', leader: '柯大卫'},
    {group: 'main', title: '直播/投影', leader: '李晨曦、戴贴柔'},
    {group: 'main', title: '接待', leader: '晓琴、彭盈盈、阿洁、玉珠'},
    {group: 'main', title: '内场执勤', leader: '李秀仁、安乐'},
    {group: 'main', title: '外场执勤', leader: '高恩慈、李忠建'},
    {group: 'main', title: '会场卫生', leader: '瑞妹、林兰琴、金娣、晓静、美秀'},
    {group: 'main', title: '外派同工', leader: ''},
    {group: 'school', title: '小小班', leader: '戴洁如、黄春来'},
    {group: 'school', title: '小班', leader: '戴秋娟、王恩浩'},
    {group: 'school', title: '中班', leader: '徐约斯、翁佩帆'},
    {group: 'school', title: '大班', leader: '徐依蕾、李琴玲'},
    {group: 'school', title: '初中班', leader: '陈洋洋、林雪成'},
    {group: 'school', title: '高中班', leader: '任志安'},
    {group: 'school', title: '以斯拉团契', leader: '毛东丽'},
    {group: 'school', title: '雅歌团契', leader: '叶来俊'},
  ],
};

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
