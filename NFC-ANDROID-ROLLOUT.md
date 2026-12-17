# かなたけ NFC：Android / GitHub Pages の公開前確認

この差分は検証用です。マージや公開、NFCの有効化、Playへの送信は含みません。

## 入口

- 公開候補：`https://kimura-jane.github.io/kanatae-app/nfc/`
- iOS検証用：`https://kimura-jane.github.io/kanatae-app/nfc/staging/`（本番の受付へ渡さない）
- タグ固有の情報はURL末尾のフラグメントだけに書く。履歴・共有画面・問い合わせには実タグのURLを残さない。検証で共有したキーは本番に流用しない。
- OSがアプリに渡さずブラウザーが開いたときは、iPhone/iPadはApp Store、AndroidはGoogle Playへ。判別不能・自動遷移不可ならストアボタンを表示。Webページ側でインストールの有無を確定する仕組みではない。
- 本番用URLをAndroidのスタンドアロン表示/TWAで受け取れたときは、認証情報を引き継がず「来店」画面を開く。URLだけでポイントを付けない。起動後に必要ならもう一度タグにタッチする。
- 初回は「来店」で利用者がNFCを許可。対応ブラウザーでは以後、画面表示中は「来店」以外でもNFC待受。非表示や受付無効時は停止。読み取り可能なNDEF URL、実読取で得たシリアルとUIDの一致、キー・カウンターを確認し、従来の仮受付キューを通す。確定はサーバー側。タグ自体の暗号学的真正性を保証する仕組みではない。

## 公開の前提（手順の実行には別途承認が必要）

1. 検証で必要なら `nfc/staging/index.html` **だけ**を公開候補にして、ホスト直下のApple関連付けを別途検証。本番用PWA一式は先に公開しない。
2. Androidでは送信済みのPlay配布版と署名証明書を確認。`https://kimura-jane.github.io/.well-known/assetlinks.json` の `com.kanatake.app` と **Playアプリ署名鍵** のSHA-256が一致すること。アップロード鍵と取り違えない。
3. 実際の配布パッケージに検証済みHTTPS App Links (VIEW, DEFAULT, BROWSABLE, autoVerify) があり、このホスト・本番パスを受け取れるか確認。Android 15以前はNDEF_DISCOVEREDの処理も確認する。このリポジトリはWeb/PWA用で、配布パッケージのAndroidManifest.xmlは含まない。必要なら元のラッパーで対象パスを限定して更新する。別アプリへの作り直し・オリジン変更はしない。
4. Android 16以降のHTTPSタグはACTION_VIEW、17以降は通知を利用者がタップ。Android 17をターゲットにNFCインテントを受ける場合のみ専用アクティビティのDISPATCH_NFC_MESSAGE保護も確認。通常のVIEW受け口にこの権限を付けない。
5. 検証の後、Workerが既存の端末ID・QR・仮受付と互換であり、NFCの有効化と停止を確認できてから、公開時点のmainの出店予定を維持して反映。QR切替日は本差分では変更しない。新しい正式キーでタグを用意し、同じ端末のポイント数が変わらず引き継がれるか確認。
6. 実機で「未インストール」「インストール済み・未起動」「起動中のホーム」「初回許可」「許可拒否・非対応」「機内モード → 再起動 → 再接続」「同日重複」「タグ停止」「QR」を切り分ける。OSで無効化したリンク、初回起動前、強制停止、ロック中などでは自動起動を保証できない。Web NFC非対応のWebViewはネイティブ対応が別途必要。

## 回帰テスト

- `node --test tests/*.test.cjs`
- PlaywrightとChromiumが使える開発環境で `node tests/nfc-browser.cjs` （ブラウザーの実行ファイルを指定する場合は環境変数 `CHROMIUM_PATH`）。ローカルファイルでHTMLから実行し、全通信を遮断またはモック。実端末・Play署名・実際のOSリンク選択・店舗での確定を保証しない。

参考：[Android NFC](https://developer.android.com/develop/connectivity/nfc/nfc) / [Android App Links](https://developer.android.com/training/app-links/verify-applinks) / [Chrome Web NFC](https://developer.chrome.com/docs/capabilities/nfc)
