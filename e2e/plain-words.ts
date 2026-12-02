/**
 * The technical words plain language leaves out of the analysis page (e2e and a scan script),
 * per language, and the exceptions: names that are not statistics (the study drug's code, the
 * biomarkers and the performance scale that are the names of patient characteristics, the
 * required "not MedDRA" of the demo dictionary's title). "Percentage points" (百分点, パーセント
 * ポイント) is the unit of a difference of two shares, not a statistical term: it stays.
 */
export const FORBIDDEN: Record<'en' | 'ja' | 'zh', RegExp[]> = {
  en: [
    /\bHR\b/,
    /\bCI\b/,
    /\bORR\b/,
    /\bBOR\b/,
    /\bCBOR\b/,
    /\bDoR\b/,
    /\bPFS\b/,
    /\bOS\b/,
    /\bITT\b/,
    /\bTEAE\b/,
    /\bCTCAE\b/,
    /\bRECIST\b/,
    /\b(CR|PR|SD|PD|NE)\b/,
    /Kaplan|Meier/i,
    /log-?rank/i,
    /\bCox\b/,
    /Clopper|Wald/,
    /hazard/i,
    /censor/i,
    /stratif/i,
    /\bmedian\b/i,
    /at risk/i,
    /confidence/i,
    /\bNR\b/,
    /best overall response/i,
    /risk difference/i,
    /\bp[ -]?value\b|\bp\b [<=]/i,
    /grade ≥|grade 3 or higher|\bgrade\b/i,
    /intention-to-treat/i,
    /\bQ1\b|\bQ3\b|\(SD\)/,
    /objective response/i,
    /progression-free/i,
    /interim|secondary endpoint/i,
  ],
  ja: [
    /HR|ハザード/,
    /CI|信頼/,
    /最良総合効果/,
    /ORR|奏効率/,
    /BOR|CBOR|DoR|PFS|OS|ITT|TEAE|CTCAE|RECIST/,
    /\b(CR|PR|SD|PD|NE)\b/,
    /カプラン|マイヤー|Kaplan/,
    /ログランク|log-rank/i,
    /Cox/,
    /打ち切り/,
    /層別/,
    /中央値/,
    /リスク集合|at risk/,
    /リスク差/,
    /p 値|p値/,
    /グレード/,
    /無増悪生存/,
    /中間解析|副次評価項目/,
  ],
  zh: [
    /HR|风险比/,
    /CI|置信/,
    /最佳总体疗效/,
    /ORR|客观缓解率/,
    /BOR|CBOR|DoR|PFS|OS|ITT|TEAE|CTCAE|RECIST/,
    /\b(CR|PR|SD|PD|NE)\b/,
    /Kaplan|Meier/,
    /log-rank/i,
    /Cox/,
    /删失/,
    /分层/,
    /中位/,
    /风险人数/,
    /风险差/,
    /P 值|p 值/,
    /级别|3 级/,
    /无进展生存/,
    /中期分析|次要终点/,
  ],
};

/** Removed from the text before the check. */
export const ALLOWED: Record<'en' | 'ja' | 'zh', string[]> = {
  en: ['MedDRA', 'KVR-3318'],
  ja: ['MedDRA', 'KVR-3318'],
  zh: ['MedDRA', 'KVR-3318'],
};

/** Plain language names a treatment arm an "arm" (治療群 / 治疗组); group / グループ / 组 belongs
 * to the reader's current group. The check catches every group / グループ / 组 of the rendered
 * page and allows only the uses listed here (removed before the check), so a new way of calling an
 * arm a group cannot slip through a list of forbidden phrases. */
export const GROUP_WORD: Record<'en' | 'ja' | 'zh', RegExp> = {
  en: /\bgroups?\b/i,
  ja: /グループ/,
  zh: /组/,
};
export const GROUP_ALLOWED: Record<'en' | 'ja' | 'zh', RegExp[]> = {
  en: [
    // the reader's group
    /\bcurrent group\b/gi,
    // the demo dictionary's level of adverse events, and its buttons
    /\borgan-system groups?\b/gi,
    /\b(Expand|Collapse) all groups\b/g,
    // a patient characteristic's name (data)
    /\bAge group\b/g,
  ],
  ja: [
    /現在のグループ/g,
    /器官系グループ/g,
    /サブグループ/g,
    /すべてのグループを(開く|閉じる)/g,
    /年齢グループ/g,
  ],
  zh: [
    /当前组/g,
    /治疗组/g,
    /对照组/g,
    /KVR-3318 组/g,
    /器官系统分组/g,
    /(展开|收起)所有分组/g,
    /亚组/g,
    /入组/g,
    /年龄组/g,
    // 随机分组 (randomization); 曲线分组 (the curves' "Curves by" picker: a field, not the arms)
    /随机分组/g,
    /曲线分组/g,
  ],
};
