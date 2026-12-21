-- REQ-785 (Dec 6, incident #457): the site check stored 404s of term pages of places we do not serve, which answer 404 on
-- purpose: /car-rental/electric-car-rental/manitoba (a province), /car-rental/g2-driver-car-rental/ywg-airport (Winnipeg's
-- airport), /body-shop/car-body-repair/puerto-rico. web/src/features/seo/coverage.ts offMarketHub stops storing them; the
-- rows already stored go here (the same rule: a /car-rental, /body-shop or /detailing term page whose place is not an Ontario
-- place (-on), Ontario, Canada, the GTA or an Ontario airport).
delete from app.gsc_url_inspection
 where state ~* 'seen by the site check' and state ~ '404'
   and path ~ '^(/[a-z]{2}(-[a-z]{2})?)?/(car-rental|body-shop|detailing)/[a-z0-9-]+/[a-z0-9-]+/?$'
   and substring(path from '([a-z0-9-]+)/?$') !~ '^(.+-on(-[0-9]+)?|ontario|canada|gta|(yyz|ytz|yhm|ykf|yow|yxu|yqg|ysb|yts|yam|yqt|yyb|yqa|ygk|ypq|yoo)-airport)$';
