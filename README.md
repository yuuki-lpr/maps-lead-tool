# Maps Lead Extractor

Google Mapsの検索結果画面から、表示されている店舗リストをCSV向けに抽出する自分用Chrome拡張です。

## 使い方

1. Chromeで `chrome://extensions` を開く
2. 右上の「デベロッパー モード」をオン
3. 「パッケージ化されていない拡張機能を読み込む」
4. `/Users/kotaniyuuki/Downloads/maps-lead-tool` を選択
5. Google Mapsで検索する
6. 拡張アイコンから「抽出開始」
7. CSVコピーまたはCSV保存

## 取れる項目

- Name
- Rating
- Review Count
- Category
- Address
- Phone
- Google Maps URL
- Website
- Source Text

## 注意

Google Mapsの画面構造に依存するため、Google側のUI変更で抽出精度が落ちることがあります。大量取得ではなく、自分用の表示結果整理を想定しています。

APIキーは拡張の設定画面に保存してください。`.places-api-key.txt` はローカル作業用で、GitHubには保存しません。
