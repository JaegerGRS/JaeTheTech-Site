/* Contact form: POSTs JSON to the Worker. The honeypot field stays empty for people. */
(function () {
  var form = document.getElementById('contact-form');
  var btn = document.getElementById('contact-submit');
  var status = document.getElementById('contact-status');
  if (!form || !btn || !status) return;

  function show(msg, ok) {
    status.hidden = false;
    status.className = ok ? 'app-code-sent' : 'login-error';
    status.textContent = msg;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var payload = {
      name: document.getElementById('contact-name').value,
      email: document.getElementById('contact-email').value,
      subject: document.getElementById('contact-subject').value,
      message: document.getElementById('contact-message').value,
      website: form.elements.website.value
    };

    btn.disabled = true;
    btn.textContent = 'Sending...';

    fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    .then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        return { ok: r.ok, body: body };
      });
    })
    .then(function (res) {
      if (res.ok && res.body.ok) {
        form.reset();
        show('Thanks, your message has been sent.', true);
      } else {
        show(res.body.error || 'Something went wrong. Please try again, or email contact@jaethetech.com.', false);
      }
    })
    .catch(function () {
      show('Connection error. Please try again, or email contact@jaethetech.com.', false);
    })
    .then(function () {
      btn.disabled = false;
      btn.textContent = 'Send message';
    });
  });
})();
