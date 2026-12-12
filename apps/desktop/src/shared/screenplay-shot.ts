import type { ScriptBlockTypeDto } from '@hairuibo/ipc-contracts';

// Only a leading camera cue is structural. Dialogue and action can mention a camera.
const label =
  /^(?:镜头(?:号)?|镜号|分镜(?:头)?|景别|运镜|机位|大特写|特写|近景|中近景|中景|中远景|全景|远景|大远景|空镜(?:头)?|主观镜头|俯拍|仰拍|航拍|跟拍|推镜头|拉镜头|摇镜头|移镜头|长镜头|固定镜头|SHOT)(?:\s*[#＃]?\s*[\d一二三四五六七八九十百]+(?:[-.]\d+)*)?(?:\s*[（(][^）)\n]{1,40}[）)])?(?:[：:、，,。\s—-]|$)/iu;
const movement =
  /^(?:镜头|摄影机)(?:缓慢|慢慢|快速|逐渐|突然|迅速|轻轻|徐徐)?(?:推近|推进|拉远|拉开|摇向|摇到|平移|移向|移至|跟随|跟拍|对准|切至|切到|扫过|俯拍|仰拍|聚焦|定格|掠过|从|沿着)/u;

export function isShotDirection(text: string, typing = false): boolean {
  const line = text.trim().replace(/^[△▲]\s*/u, '');
  const tag = /^[【〖[]([^】〗\]\n]+)[】〗\]]/u.exec(line)?.[1];
  if (tag) return label.test(tag.trim()) || tag === '主观';
  if (movement.test(line) || /^第[一二三四五六七八九十百\d]+镜(?:头)?[：:\s、]/u.test(line))
    return true;
  // A bare label may still become a noun while typing (e.g. 镜头盖).
  return (!typing || !/^[\p{L}\d]+$/u.test(line)) && label.test(line);
}

export function screenplayLineType(type: ScriptBlockTypeDto, text: string): ScriptBlockTypeDto {
  return type === 'ACTION' && isShotDirection(text) ? 'SHOT' : type;
}
