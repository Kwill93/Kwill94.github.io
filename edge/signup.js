/* Daily Brief signup box. Email addresses go straight to Buttondown; EdgeBoard never stores them. */
(function () {
  'use strict';
  const u = String((window.EDGE_CONFIG || {}).buttondownUsername || '').trim();
  const inBrief = /\/brief\//.test(location.pathname);
  const briefHref = inBrief ? './' : 'brief/';
  const html = u
    ? `<form class="signup card" action="https://buttondown.com/api/emails/embed-subscribe/${encodeURIComponent(u)}" method="post" target="_blank">
        <div class="signup-copy"><b>Get the Daily Brief</b><span class="muted small">Model picks, leans, injuries and weather in your inbox every morning. Free, unsubscribe anytime.</span></div>
        <div class="signup-form"><input type="email" name="email" placeholder="you@example.com" required aria-label="Email address" />
        <input type="hidden" name="embed" value="1" /><button class="btn cta" type="submit">Subscribe</button></div>
        <div class="muted small signup-fine">21+. Research only, never betting advice. Emails are handled by Buttondown. <a href="${inBrief ? '../' : ''}privacy.html">Privacy</a></div></form>`
    : `<div class="signup card"><div class="signup-copy"><b>Daily Brief</b><span class="muted small">Model picks, leans, injuries and weather, posted every morning.${inBrief ? '' : ` <a href="${briefHref}">Read today's brief →</a>`} Email delivery is coming soon.</span></div></div>`;
  document.querySelectorAll('#signupSlot, .signup-slot').forEach((el) => { el.innerHTML = html; });
})();
