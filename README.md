# sol-vimium-jp

日本語のページを、キーボードだけで速く見て回るためのChrome拡張です。
[Vimium](https://github.com/philc/vimium)のフォーク版で、日本語の検索や一覧などを足しています。

まだ試作で、Chromeウェブストアには出していません。

*A fork of Vimium for reading Japanese pages with the keyboard: search by typing romaji or by meaning,
in the page and in every list of the Vomnibar, move by Japanese words, list headings, notes and more.
The interface is in Japanese and English.*

## できること

元のVimiumのキーは、そのまま使えます（[元の説明](README.vimium.md)、英語）。足した物の一部です。

| キー | 動き |
| --- | --- |
| `/` | ページ内検索。`kensaku` で「検索」、`pasokon` で「PC」も見つかる |
| `s` | リンクの文字をローマ字で打って開く |
| `o` | タブ、よく見るサイト、ブックマーク、履歴を、打つ前から種類ごとに並べる |
| `ga` | 開いている全部のタブの本文を探す |
| `go` / `gl` | 見出しの一覧 / 打った言葉を含む文の一覧。選ぶとページも動く。リンクならEnterで開く |
| `gm` / `gM` | 段落に付箋を貼る / 付箋の一覧 |
| `gr` | 文節を順に光らせて、速く読む |
| `v` のあと `w` `e` `b` | 日本語も単語ごとに選ぶ |
| `v` のあと `t` | 選んだ所を、このパソコンの中で訳す（Chrome 138以上） |
| `wf` `wo` `wT` など | 2つのタブを左右に並べる（Chrome 155以上） |
| `ym` / `yc` | Markdownでコピー / AIのチャットの入力欄に入れる |

全部のキーは[説明書](README.sol-vimium-jp.txt)か、拡張の中で `?` を押すと見られます。足した機能は、設定画面で1つずつ切れます。

## どこでもローマ字のまま日本語を探せる（migemo）

日本語入力に切り替えずに、`kensaku` で「検索」が見つかります。ページ内検索だけでなく、Vomnibar（画面に出る検索欄と一覧）の全部で使えます。

- **ページの中：** `/` の検索、`s` のリンク選び、`gv`（打った文字の所から選択を始める）
- **Vomnibarの一覧：** `o`（タブ、よく見るサイト、ブックマーク、履歴）、`T`（タブ）、`b`（ブックマーク）、`ga`（全部のタブの本文）、`go`（見出し）、`gl`（文）、`gM`（付箋）、`gy`（コピーの履歴）、`:`（操作）

使っている物は次の3つです。どれも拡張に入っていて、探す時に通信はしません。

| 役割 | 使っている物 |
| --- | --- |
| ローマ字から日本語を探す | [jsmigemo](https://github.com/oguna/jsmigemo) |
| 読みから漢字を引く辞書 | [Mozc](https://github.com/google/mozc)の公開辞書から作った物 |
| 意味の近い言葉（`pasokon` で「PC」） | [SudachiDict](https://github.com/WorksApplications/SudachiDict)の同義語辞書 |

## 入れ方

1. このリポジトリをダウンロードして展開する
2. Chromeで `chrome://extensions` を開き、「デベロッパー モード」を入れる
3. 「パッケージ化されていない拡張機能を読み込む」で、展開したフォルダを選ぶ
4. 開いていたページを再読み込みする

VimiumやVimium Cは、キーがぶつかるのでオフにしてください。

新しい版にする時は、フォルダの名前と場所を変えずに中身を入れ替えます。変えると、Chromeが別の拡張として扱い、設定や付箋が引き継がれません。その時は、設定画面の「保存と復元」で移せます。

## データの扱い

詳しくは[PRIVACY.md](PRIVACY.md)にあります。

- 付箋、タブの番号は、このパソコンの中だけに残します。
- コピーの履歴とタブの縮小画像は、メモリの中だけに置き、Chromeを閉じると消えます。
- 設定は、元のVimiumと同じく、Chromeの同期の対象です。
- `yc` は、文章をチャットの入力欄に入れるだけで、送信はしません。
- `o` で検索エンジンの言葉を使うと、元のVimiumと同じく、そのサイトへ候補を問い合わせます。

## 開発

- 足した機能の試験は `tests/sol-vimium-jp/` にあります。[jsdom](https://github.com/jsdom/jsdom)を入れて、`node --js-regexp-modifiers --test tests/sol-vimium-jp/*.mjs` で動きます。
- 元からある試験は `./make.js test-unit` で動きます（Denoが要ります）。
- 辞書は `tools/build_dict.py` と `tools/build_synonyms.py` で作ります。
- 表示の文は `_locales/` にあります。言語を足すには、`_locales/en` を写して訳します。

## ライセンス

元のVimiumと同じMITライセンスです（[MIT-LICENSE.txt](MIT-LICENSE.txt)）。

次の物を含みます。表示の全文は[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt)にあります。

- [Vimium](https://github.com/philc/vimium)：Phil Crosby、Ilya Sukharほか（[CREDITS](CREDITS)）
- [jsmigemo](https://github.com/oguna/jsmigemo)：oguna（MIT）
- [Mozc](https://github.com/google/mozc)の公開辞書：ローマ字の辞書の元
- [SudachiDict](https://github.com/WorksApplications/SudachiDict)の同義語辞書：Works Applications（Apache License 2.0）
