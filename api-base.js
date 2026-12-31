/**
 * Where the courses come from (window.GOLF_API, put before '/api/...').
 *
 * A published site asks its own server: the lists, "My courses" and what is deleted there belong to the site one is on. The address of the
 * real game used to be written into the pages, so a test site listed, liked and deleted the real game's courses. Only a page opened on one's
 * own computer (localhost, or straight from a file), where there often is no database, still shows the real game's.
 */
(function () {
    'use strict';
    const own = /^https?:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    window.GOLF_API = own ? '' : 'https://3d-golf-ar-production.up.railway.app';
})();
