/* Car Hub IPTV – רשימת ערוצים פתוחים וחינמיים (FTA / FAST) מאומתים עם HLS ו-CORS */
(function () {
  'use strict';
  window.CARHUB_IPTV_CATEGORIES = [
    { id: 'israel', ic: '🇮🇱', name: 'ישראל' },
    { id: 'news', ic: '📰', name: 'חדשות' },
    { id: 'sports', ic: '⚽', name: 'ספורט' },
    { id: 'music', ic: '🎵', name: 'מוזיקה' },
    { id: 'doc', ic: '🌍', name: 'מדע וטבע' },
    { id: 'entertainment', ic: '🎬', name: 'בידור וילדים' },
    { id: 'fav', ic: '⭐', name: 'מועדפים' }
  ];

  window.CARHUB_IPTV_CHANNELS = [
    // 🇮🇱 ישראל (11)
    { id: 'kan11', cat: 'israel', name: 'כאן 11', desc: 'תאגיד השידור הישראלי', badge: '11', color: '#1d4ed8', url: 'https://kancdn.medonecdn.net/livehls/oil/kancdn-live/live/kan11/live.livx/playlist.m3u8' },
    { id: 'kan_edu', cat: 'israel', name: 'כאן חינוכית', desc: 'תוכניות ילדים, נוער וחינוך', badge: '23', color: '#0284c7', url: 'https://kancdn.medonecdn.net/livehls/oil/kancdn-live/live/kan_edu/live.livx/playlist.m3u8' },
    { id: 'makan33', cat: 'israel', name: 'מכאן 33', desc: 'תאגיד השידור בערבית', badge: '33', color: '#0369a1', url: 'https://kancdn.medonecdn.net/livehls/oil/kancdn-live/live/makan/live.livx/playlist.m3u8' },
    { id: 'reshet13', cat: 'israel', name: 'רשת 13', desc: 'חדשות, אקטואליה ובידור', badge: '13', color: '#b91c1c', url: 'https://d2xg1g9o5vns8m.cloudfront.net/out/v1/0855d703f7d5436fae6a9c7ce8ca5075/index.m3u8' },
    { id: 'now14', cat: 'israel', name: 'עכשיו 14', desc: 'חדשות ואקטואליה מישראל', badge: '14', color: '#1e3a8a', url: 'https://r.il.cdn-redge.media/livehls/oil/ch14/live/ch14/live.livx/playlist.m3u8' },
    { id: 'i24_he', cat: 'israel', name: 'i24NEWS עברית', desc: 'שידורי חדשות 24/7 בעברית', badge: 'i24', color: '#2563eb', url: 'https://i24newshebrew-cdn.encoders.immergo.tv/master.m3u8' },
    { id: 'economy10', cat: 'israel', name: 'ערוץ הכלכלה', desc: 'כלכלה, עסקים ושוק ההון', badge: '10', color: '#0f766e', url: 'https://r.il.cdn-redge.media/livehls/oil/calcala-live/live/channel10/live.livx/playlist.m3u8' },
    { id: 'ch9_il', cat: 'israel', name: 'ערוץ 9', desc: 'חדשות ובידור ברוסית מישראל', badge: '9', color: '#4338ca', url: 'https://contact.gostreaming.tv/Con-11/index.m3u8' },
    { id: 'hidabroot', cat: 'israel', name: 'הידברות', desc: 'יהדות, הרצאות ותוכן משפחתי', badge: '97', color: '#047857', url: 'https://cdn.cybercdn.live/HidabrootIL/Live97/playlist.m3u8' },
    { id: 'comedy_il', cat: 'israel', name: 'ערוץ הקומדיה', desc: 'מערכונים, סטנדאפ ובידור', badge: '😂', color: '#d97706', url: 'https://d15ds134q59udk.cloudfront.net/out/v1/fbba879221d045598540ee783b140fe2/index.m3u8' },
    { id: 'shelanu', cat: 'israel', name: 'שלנו TV', desc: 'טלוויזיה ישראלית לתפוצות', badge: 'TV', color: '#0ea5e9', url: 'https://1247634592.rsc.cdn77.org/1247634592/playlist.m3u8' },
    { id: 'i24_ar', cat: 'israel', name: 'i24NEWS בערבית', desc: 'שידורי חדשות 24/7 בערבית', badge: 'i24', color: '#2563eb', url: 'https://hlspackager.akamaized.net/live/DB/i24_ARABIC/HLS/i24_ARABIC.m3u8' },
    { id: 'i24_fr', cat: 'israel', name: 'i24NEWS בצרפתית', desc: 'שידורי חדשות 24/7 בצרפתית', badge: 'i24', color: '#1d4ed8', url: 'https://i24newsfrench-cdn.encoders.immergo.tv/master.m3u8' },
    { id: 'hala', cat: 'israel', name: 'הלא TV', desc: 'ערוץ של פאנט – לא משדר 24/7', badge: 'הלא', color: '#0f766e', url: 'https://stream.panet.com/edge/halaTV/playlist.m3u8' },
    { id: 'reality_il', cat: 'israel', name: 'ערוץ הריאליטי', desc: 'תוכניות ריאליטי ישראליות', badge: '📺', color: '#be123c', url: 'https://d2dffl3588mvfk.cloudfront.net/out/v1/d8e15050ca4148aab0ee387a5e2eb46b/index_1.m3u8' },
    { id: 'vacation_il', cat: 'israel', name: 'ערוץ החופשות', desc: 'תיירות, נופש וחופשות', badge: '🏖️', color: '#0891b2', url: 'https://d1yd8hohnldm33.cloudfront.net/out/v1/19dee23c2cc24f689bd4e1288661ee0c/index_2.m3u8' },
    { id: 'patefona', cat: 'israel', name: 'פטפונה TV', desc: 'מוזיקה ותרבות קלאסית', badge: '🎼', color: '#7c3aed', url: 'https://tv.patefona.com/tv/live.m3u8' },
    { id: 'angel_he', cat: 'israel', name: 'אנג׳ל TV עברית', desc: 'ערוץ דתי בעברית', badge: 'TV', color: '#b45309', url: 'https://janya-digimix.akamaized.net/vglive-sk-150533/hebrew/ngrp:angelhebrew_all/playlist.m3u8' },
    { id: 'kabbalah', cat: 'israel', name: 'קבלה לעם', desc: 'שיעורי קבלה – לא משדר 24/7', badge: '✡', color: '#4338ca', url: 'https://edge3.uk.kab.tv/live/tv66-heb-high/playlist.m3u8' },
    { id: 'israeli_net', cat: 'israel', name: 'הערוץ הישראלי', desc: 'תוכניות ישראליות לתפוצות', badge: 'IL', color: '#0369a1', url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/the_israeli_network/live.livx/playlist.m3u8' },

    // 📰 חדשות מהעולם (7)
    { id: 'i24_en', cat: 'news', name: 'i24NEWS English', desc: 'חדשות מישראל והמזרח התיכון באנגלית', badge: 'i24', color: '#1d4ed8', url: 'https://hlspackager.akamaized.net/live/DB/i24_ENGLISH/HLS/i24_ENGLISH.m3u8' },
    { id: 'sky_news', cat: 'news', name: 'Sky News', desc: 'חדשות חיות מבריטניה והעולם', badge: 'SKY', color: '#dc2626', url: 'https://dash4.antik.sk/live/test_skynews/playlist.m3u8' },
    { id: 'euronews', cat: 'news', name: 'Euronews', desc: 'חדשות מאירופה והעולם באנגלית', badge: 'EU', color: '#0284c7', url: 'https://dash4.antik.sk/live/test_euronews/playlist.m3u8' },
    { id: 'dw_en', cat: 'news', name: 'DW English', desc: 'דויטשה ולה – חדשות מגרמניה והעולם', badge: 'DW', color: '#0369a1', url: 'https://amg01644-amg01644c1-amgplt0343.playout.now3.amagi.tv/ts-eu-w1-n2/playlist/amg01644-amg01644c1-amgplt0343/playlist.m3u8' },
    { id: 'abc_news', cat: 'news', name: 'ABC News Live', desc: 'חדשות חיות מארה"ב', badge: 'ABC', color: '#1e293b', url: 'https://abcnews-livestreams.akamaized.net/out/v1/42a9b78d0a1f4b6599bbdfb1ae512bc4/abcn-live-01-cmaf-manifest/abcn-live-01-index.m3u8' },
    { id: 'nbc_news', cat: 'news', name: 'NBC News NOW', desc: 'שידורי חדשות 24/7 מארה"ב', badge: 'NBC', color: '#7c3aed', url: 'https://d1si3n1st4nkgb.cloudfront.net/10502/88896001/hls/master.m3u8?ads.xumo_channelId=88896001' },
    { id: 'aje', cat: 'news', name: 'Al Jazeera English', desc: 'חדשות בינלאומיות באנגלית', badge: 'AJ', color: '#b45309', url: 'https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8' },

    // ⚽ ספורט (5)
    { id: 'redbull', cat: 'sports', name: 'Red Bull TV', desc: 'ספורט אקסטרים, מירוצים ואירועים חיים', badge: 'RB', color: '#be123c', url: 'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8' },
    { id: 'fifaplus', cat: 'sports', name: 'FIFA+', desc: 'כדורגל עולמי, תקצירים ותוכניות', badge: 'FIFA', color: '#1d4ed8', url: 'https://95cedebd.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/Vml6aW9fRklGQVBsdXNFbmdsaXNoX0hMUw/playlist.m3u8' },
    { id: 'golazo', cat: 'sports', name: 'CBS Sports Golazo', desc: 'ערוץ כדורגל 24/7', badge: '⚽', color: '#15803d', url: 'https://dai.google.com/linear/hls/event/7f3Wv6f7QEKfQna22jHqLQ/master.m3u8' },
    { id: 'fueltv', cat: 'sports', name: 'FUEL TV', desc: 'גלישה, סקייטבורד וספורט פעולה', badge: 'FUEL', color: '#ea580c', url: 'https://amg01074-fueltv-fueltvemeaen-rakuten-b6j62.amagi.tv/hls/amagi_hls_data_rakutenAA-fueltvemeaen/CDN/master.m3u8' },
    { id: 'tennis', cat: 'sports', name: 'Tennis Channel', desc: 'משחקי טניס ותוכניות מהעולם', badge: '🎾', color: '#65a30d', url: 'https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg01444-tennischannelth-tennischannelnl-samsungnl/playlist.m3u8' },

    // 🎵 מוזיקה (6)
    { id: 'vevo2k', cat: 'music', name: 'Vevo 2K', desc: 'קליפים ולהיטי שנות ה-2000', badge: '2K', color: '#db2777', url: 'https://d3150hggbcolbo.cloudfront.net/Vevo_2K.m3u8' },
    { id: 'vevo80s', cat: 'music', name: 'Vevo 80s', desc: 'קלאסיקות וקליפים משנות ה-80', badge: '80s', color: '#9333ea', url: 'https://d3svsvgc81yfe1.cloudfront.net/Vevo_80s.m3u8' },
    { id: 'vevo70s', cat: 'music', name: 'Vevo 70s', desc: 'להיטים משנות ה-70', badge: '70s', color: '#c2410c', url: 'https://d341pfs1smb2ef.cloudfront.net/Vevo_70s.m3u8' },
    { id: 'qello', cat: 'music', name: 'Qello Concerts', desc: 'הופעות חיות מלאות מכל הזמנים', badge: 'LIVE', color: '#4f46e5', url: 'https://lotus.stingray.com/manifest/qello-qello001-montreal/samsungtvplus/master.m3u8' },
    { id: 'deluxe', cat: 'music', name: 'Deluxe Music', desc: 'פופ, רוק וקליפים חדשים', badge: 'DLX', color: '#0891b2', url: 'https://sdn-global-live-streaming-packager-cache.3qsdn.com/13456/13456_264_live.m3u8' },
    { id: 'clubbing', cat: 'music', name: 'Clubbing TV', desc: 'מוזיקה אלקטרונית, דאנס ו-DJ', badge: 'DJ', color: '#7e22ce', url: 'https://a-cdn.klowdtv.com/live3/clubbingtv_720p/playlist.m3u8' },

    // 🌍 מדע וטבע (5)
    { id: 'bbcearth', cat: 'doc', name: 'BBC Earth', desc: 'טבע, בעלי חיים ותוכניות מדע', badge: 'BBC', color: '#047857', url: 'https://amg00793-amg00793c6-vizio-us-2670.playouts.now.amagi.tv/playlist/amg00793-bbcstudios-bbcearthaall-vizious/playlist.m3u8' },
    { id: 'adv_earth', cat: 'doc', name: 'Adventure Earth', desc: 'מסעות, טבע והרפתקאות בעולם', badge: '🌍', color: '#0d9488', url: 'https://a57e9c69976649b582a8d7604c00e69a.mediatailor.us-east-1.amazonaws.com/v1/master/44f73ba4d03e9607dcd9bebdcb8494d86964f1d8/RlaxxTV-eu_AdventureEarth/playlist.m3u8' },
    { id: 'inwonder', cat: 'doc', name: 'InWonder', desc: 'מדע, טכנולוגיה ותגליות', badge: '🔬', color: '#2563eb', url: 'https://amg00861-terninternation-inwonder-samsungau-1k63k.amagi.tv/playlist/amg00861-terninternation-inwonder-samsungau/playlist.m3u8' },
    { id: 'inwild', cat: 'doc', name: 'INWILD', desc: 'חיות בר וטבע פראי', badge: '🦁', color: '#15803d', url: 'https://amg00861-terninternation-inwild-samsunguk-w5wic.amagi.tv/playlist/amg00861-terninternation-inwild-samsunguk/playlist.m3u8' },
    { id: 'docplus', cat: 'doc', name: 'Documentary+', desc: 'סרטים תיעודיים מכל העולם', badge: 'DOC', color: '#334155', url: 'https://ef79b15c8c7c46c7a9de9d33001dbd07.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-859-DOCUMENTARYPLUS-DOCUMENTARYPLUS/mt/documentaryplus/859/hls/master/playlist.m3u8' },

    // 🎬 בידור וילדים (6)
    { id: 'amc_thrill', cat: 'entertainment', name: 'AMC Thrillers', desc: 'סרטי מתח ואקשן', badge: 'AMC', color: '#991b1b', url: 'https://amc-rushbyamc-1-us.vizio.wurl.tv/playlist.m3u8' },
    { id: 'artflix', cat: 'entertainment', name: 'ARTFLIX Classics', desc: 'קלאסיקות קולנוע מכל הזמנים', badge: '🎬', color: '#6d28d9', url: 'https://amogonetworx-artflix-1-nl.samsung.wurl.tv/playlist.m3u8' },
    { id: 'movies30a', cat: 'entertainment', name: '30A Classic Movies', desc: 'סרטים קלאסיים חינמיים', badge: '30A', color: '#b45309', url: 'https://30a-tv.com/feeds/pzaz/30atvmovies.m3u8' },
    { id: 'pbskids', cat: 'entertainment', name: 'PBS Kids', desc: 'ערוץ ילדים חינוכי באנגלית', badge: 'KIDS', color: '#16a34a', url: 'https://livestream.pbskids.org/out/v1/14507d931bbe48a69287e4850e53443c/est.m3u8' },
    { id: 'lego', cat: 'entertainment', name: 'LEGO Channel', desc: 'סדרות ואנימציה של לגו', badge: 'LEGO', color: '#ca8a04', url: 'https://dltiqboxjw21d.cloudfront.net/index.m3u8' },
    { id: 'babyshark', cat: 'entertainment', name: 'Baby Shark TV', desc: 'שירים ותוכניות לקטנטנים', badge: '🦈', color: '#0284c7', url: 'https://newidco-babysharktv-1-us.roku.wurl.tv/playlist.m3u8' }
  ];
})();
