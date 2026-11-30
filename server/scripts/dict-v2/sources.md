# 词库 v2 数据源与构建说明

> 生成文件 `server/data/dict-v2.json` 默认不提交（见根目录 `.gitignore`）。
> 需要更新词库时，把下列文件放到 `server/.dict-cache/`，再执行构建/导入。

## 文件清单

| 缓存文件 | 来源 | 说明 |
|---|---|---|
| `cycb2.tsv` | [zispace/hanzi-words-cycb](https://github.com/zispace/hanzi-words-cycb) `现代汉语常用词表（第2版）.tsv` | 56,790 条主白名单；含频序号、专名分类、拼音 |
| `yiwu.tsv` | 同上 `义务教育常用词表（草案）.tsv` | 17,079 条；词性/分级/义类编码 |
| `yiwu_sem.tsv` | 同上 `义务教育常用词表（草案）-义类对照表.tsv` | 1,907 个义类编码 → 路径名 |
| `idiom.json` | [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua) `data/idiom.json` | 30,895 条成语；中文释义/出处/例句 |
| `ci.json` | 同上 `data/ci.json` | 264,434 条词语释义（中文，偏古；兜底） |
| `mapull-word.json` | [mapull/chinese-dictionary](https://github.com/mapull/chinese-dictionary) `202304` release `data/word/word.json` | 320,349 条现代词语释义；覆盖常见词 |
| `XDHYCD7th.txt` | [CNMan/XDHYCD7th](https://github.com/CNMan/XDHYCD7th) | 《现代汉语词典》第7版社区转录；**版权数据，仅本地使用，不要随仓库分发** |
| `cilin.utf8.txt` | [One-sixth/HIT-IR-Lab-Tongyici-Cilin-Extended](https://github.com/One-sixth/HIT-IR-Lab-Tongyici-Cilin-Extended) | 同义词词林扩展版（GBK 转 UTF-8）；主题标签辅助，学术使用需确认授权 |
| `jieba-dict.txt` | `@node-rs/jieba` 的 `dict.txt` | 只取词频/词性，不再作为词表 |

## 构建

```bash
cd server
node scripts/dict-v2/build.js     # 生成 data/dict-v2.json + report
node scripts/dict-v2/import.js --dry-run
node scripts/dict-v2/import.js    # 备份 + 清空 dictionary + 导入 + 广播
```

## 当前口径

- 词表：常用词表 2-6 字 + 成语库（常用词表内，或 jieba 词频 ≥5）。
- 剔除：代词/介词/连词/助词/叹词/拟声/数词/量词等虚词。
- 释义优先级：`manual` > `idiom` > `XDHYCD` > `mapull` > `ci`。
- 标签：类型（常用词/成语/惯用语/专名）+ 词性 + 学段 + 主题（义务教育义类 / 同义词词林映射）。
- 稀有度：常用词表频序号在候选集内分 30%/60% 档；成语单独 `idiom`。

## 版权提示

- `cycb2.tsv` / `yiwu.tsv` 是公开出版词表的社区转录，仓库未标许可证；商用前请确认授权。
- `idiom.json` / `ci.json` 仓库声明 MIT，但数据来源与汉典等商业词典有关，底层版权并不干净。
- `mapull-word.json` 仓库声明 MIT，但 README 明确参考了汉典等商业数据。
- `XDHYCD7th.txt` 是《现代汉语词典》第7版的社区转录，**没有授权**；仅适合个人/内部验证，公开发布/商用请取得授权或改用合规数据。
- `cilin.utf8.txt` 为哈工大社会计算与信息检索研究中心成果，学术使用需遵守其说明。
