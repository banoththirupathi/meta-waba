const express = require('express');

const app = express();
const PORT = 3000;

// Parse JSON bodies
app.use(express.json({ type: '*/*' }));

// In-memory storage for the latest onboarding data and raw payload
let latestOnboardingData = null;
let latestRawPayload = null;

// GET /webhook - Meta verification
app.get('/webhook', (req, res) => {
	const mode = req.query['hub.mode'];
	const token = req.query['hub.verify_token'];
	const challenge = req.query['hub.challenge'];

	if (mode === 'subscribe' && token === 'my_verify_token') {
		console.log('Webhook verified successfully.');
		return res.status(200).send(challenge);
	}

	console.warn('Webhook verification failed:', { mode, token });
	return res.sendStatus(403);
});

// POST /webhook - Handle onboarding response
app.post('/webhook', (req, res) => {
	const body = req.body || {};
	console.log('🔔 Received webhook payload:', JSON.stringify(body, null, 2));

	// Check if this is an onboarding payload (not just message/status updates)
	const isOnboardingPayload = isOnboardingEvent(body);
	
	console.log('🔍 Is onboarding payload?', isOnboardingPayload);
	
	if (isOnboardingPayload) {
		console.log('✅ This is an onboarding event - updating dashboard data');
		
		// Extract expected fields from possible locations
		const extracted = extractOnboardingFields(body);

		console.log('📊 Extracted onboarding data:', extracted);

		// Persist latest payloads for dashboard
		latestOnboardingData = extracted;
		latestRawPayload = body;
	} else {
		console.log('ℹ️ This is a regular message/status update - not updating dashboard');
		// For debugging, let's also store regular payloads temporarily
		latestRawPayload = body;
	}

	// Always respond 200
	return res.status(200).json({ received: true });
});

function isOnboardingEvent(payload) {
	// Check if this is an actual onboarding event vs regular message/status updates
	try {
		console.log('🔍 Checking payload structure...');
		
		// Look for specific onboarding indicators
		if (payload.object === 'whatsapp_business_account' && Array.isArray(payload.entry)) {
			const entry = payload.entry[0];
			if (entry && Array.isArray(entry.changes)) {
				const change = entry.changes[0];
				if (change && change.value) {
					const value = change.value;
					
					console.log('📋 Payload details:', {
						field: change.field,
						event: value.event,
						hasAppId: !!value.app_id,
						hasToken: !!value.token,
						hasBusinessId: !!value.business_id,
						hasWabaId: !!value.waba_id,
						hasPhoneNumberId: !!value.phone_number_id,
						hasPartnerAppId: !!value.partner_app_id,
						hasWabaInfo: !!value.waba_info,
						hasMessages: !!(value.messages || value.statuses),
						hasContacts: !!value.contacts
					});
					
					// Check for onboarding-specific fields that indicate actual onboarding
					// Meta sends these fields during the embedded signup flow
					const hasOnboardingFields = (
						value.app_id || 
						value.token || 
						value.business_id ||
						value.waba_id ||
						value.phone_number_id ||
						value.partner_app_id ||
						value.waba_info ||
						// Check for onboarding events
						(value.event && ['PARTNER_ADDED', 'PARTNER_APP_INSTALLED', 'ONBOARDING_COMPLETE'].includes(value.event)) ||
						// Check if this is a field change related to account setup
						(change.field && ['account', 'business_account', 'app', 'embedded_signup', 'account_update'].includes(change.field)) ||
						// Check for embedded signup specific indicators
						value.embedded_signup ||
						value.onboarding_complete ||
						value.account_setup
					);
					
					// If it's just messages or statuses without onboarding fields, it's not onboarding
					const isJustMessages = (
						change.field === 'messages' && 
						(value.messages || value.statuses) && 
						!hasOnboardingFields
					);
					
					const result = hasOnboardingFields && !isJustMessages;
					console.log('🎯 Onboarding check result:', result);
					return result;
				}
			}
		}
		
		// Check for direct onboarding payload structure
		if (payload.app_id || payload.token || payload.business_id || payload.waba_id) {
			console.log('✅ Direct onboarding payload detected');
			return true;
		}
		
		// Check for Meta embedded signup specific payloads
		if (payload.embedded_signup || payload.onboarding_complete) {
			console.log('✅ Embedded signup payload detected');
			return true;
		}
		
		// TEMPORARY: For debugging, let's be more permissive and capture any payload
		// that might contain useful data for onboarding
		if (payload.object === 'whatsapp_business_account') {
			console.log('⚠️ TEMPORARY: Capturing all whatsapp_business_account payloads for debugging');
			return true;
		}
		
		console.log('❌ Not an onboarding event');
		return false;
	} catch (e) {
		console.warn('Error checking if payload is onboarding event:', e);
		return false;
	}
}

function extractOnboardingFields(payload) {
	// Default structure with undefined when not found
	const result = {
		user_name: undefined,
		email: undefined,
		phone_number: undefined,
		business_id: undefined,
		waba_id: undefined,
		app_id: undefined,
		phone_number_id: undefined,
		token: undefined,
		access_token: undefined,
		webhook_verify_token: undefined,
		event_type: undefined,
		onboarding_status: undefined
	};

	// Direct flat fields if provided
	result.user_name = payload.user_name ?? result.user_name;
	result.email = payload.email ?? result.email;
	result.phone_number = payload.phone_number ?? result.phone_number;
	result.business_id = payload.business_id ?? result.business_id;
	result.waba_id = payload.waba_id ?? result.waba_id;
	result.app_id = payload.app_id ?? result.app_id;
	result.phone_number_id = payload.phone_number_id ?? result.phone_number_id;
	result.token = payload.token ?? result.token;
	result.access_token = payload.access_token ?? result.access_token;
	result.webhook_verify_token = payload.webhook_verify_token ?? result.webhook_verify_token;

	// Common WhatsApp Embedded Signup / Webhook shapes (defensive parsing)
	try {
		// e.g., { entry: [{ id: "<WABA_ID>", changes: [{ value: { ... } }] }] }
		const entry = Array.isArray(payload.entry) ? payload.entry[0] : undefined;
		const change = entry && Array.isArray(entry.changes) ? entry.changes[0] : undefined;
		const value = change && change.value ? change.value : undefined;
		if (value && typeof value === 'object') {
			// Direct fields sometimes present in embedded signup payloads
			result.user_name = value.user_name ?? result.user_name;
			result.email = value.email ?? result.email;
			result.phone_number = value.phone_number ?? result.phone_number;
			result.business_id = value.business_id ?? result.business_id;
			result.waba_id = value.waba_id ?? result.waba_id;
			result.app_id = value.app_id ?? result.app_id;
			result.phone_number_id = value.phone_number_id ?? result.phone_number_id;
			result.token = value.token ?? result.token;
			result.access_token = value.access_token ?? result.access_token;
			result.webhook_verify_token = value.webhook_verify_token ?? result.webhook_verify_token;

			// Fields present in WhatsApp message webhook payloads
			// e.g., value.metadata.display_phone_number, value.metadata.phone_number_id
			if (value.metadata) {
				const meta = value.metadata;
				result.phone_number = meta.display_phone_number ?? result.phone_number;
				result.phone_number_id = meta.phone_number_id ?? result.phone_number_id;
			}

			// Extract contact profile name if available as a proxy for user_name
			if (Array.isArray(value.contacts) && value.contacts[0]) {
				const contact = value.contacts[0];
				if (contact.profile && contact.profile.name) {
					result.user_name = contact.profile.name ?? result.user_name;
				}
				// Some payloads include contact wa_id as the user's phone
				if (contact.wa_id && !result.phone_number) {
					result.phone_number = contact.wa_id;
				}
			}

			// The outer entry id commonly represents business (WABA) id
			result.business_id = entry && entry.id ? entry.id : result.business_id;
			
			// Extract WABA info from onboarding events
			if (value.waba_info) {
				result.waba_id = value.waba_info.waba_id ?? result.waba_id;
				result.business_id = value.waba_info.owner_business_id ?? result.business_id;
			}
			
			// Extract partner app info
			if (value.partner_app_id) {
				result.app_id = value.partner_app_id ?? result.app_id;
			}
			
			// Extract event type and status
			if (value.event) {
				result.event_type = value.event;
				result.onboarding_status = value.event === 'PARTNER_APP_INSTALLED' ? 'Complete' : 'In Progress';
			}
		}
	} catch (e) {
		console.warn('Error extracting from nested payload shape:', e);
	}

	return result;
}

// Expose latest onboarding JSON for the dashboard
app.get('/onboarding', (req, res) => {
	return res.status(200).json({
		latest: latestOnboardingData,
		raw: latestRawPayload
	});
});

// Minimal dashboard UI
app.get('/', (req, res) => {
	const onboardingUrl = 'https://business.facebook.com/messaging/whatsapp/onboard/?app_id=4028174954163692&config_id=1094983896159006&extras=%7B%22sessionInfoVersion%22%3A%223%22%2C%22version%22%3A%22v3%22%7D';
	res.set('Content-Type', 'text/html; charset=utf-8');
	return res.send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>WhatsApp Onboarding Dashboard</title>
<style>
body { font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; margin: 24px; color: #111; }
h1 { font-size: 20px; margin: 0 0 12px; }
.actions { margin: 16px 0 24px; }
.btn { display: inline-block; background: #0866ff; color: #fff; padding: 10px 14px; border-radius: 8px; text-decoration: none; }
.grid { display: grid; grid-template-columns: 200px 1fr; gap: 8px 12px; align-items: center; max-width: 720px; margin-bottom: 24px; }
.label { color: #555; }
.value { font-weight: 600; word-break: break-all; }
.card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; }
.muted { color: #6b7280; }
pre { background: #0b1021; color: #e5e7eb; padding: 12px; border-radius: 8px; overflow: auto; }
small { color: #6b7280; }
</style>
</head>
<body>
<h1>Meta WhatsApp Business API - Onboarding Dashboard</h1>
<div class="actions">
  <a class="btn" href="${onboardingUrl}" target="_blank" rel="noopener noreferrer">Open Meta Onboarding</a>
</div>

  <div class="card">
    <div id="onboarding-data" style="display:none">
      <div style="margin-bottom: 20px; padding: 16px; background: #f0f9ff; border: 1px solid #0ea5e9; border-radius: 8px;">
        <h3 style="margin: 0 0 8px 0; color: #0369a1; font-size: 16px;">✅ Onboarding Complete!</h3>
        <p style="margin: 0; color: #0369a1; font-size: 14px;">Meta has successfully processed your WhatsApp Business API onboarding.</p>
      </div>
      
      <div class="grid">
        <div class="label">Event Type</div><div class="value" id="event_type">—</div>
        <div class="label">Status</div><div class="value" id="onboarding_status">—</div>
        <div class="label">App ID</div><div class="value" id="app_id">—</div>
        <div class="label">WABA ID</div><div class="value" id="waba_id">—</div>
        <div class="label">Business ID</div><div class="value" id="business_id">—</div>
        <div class="label">Phone Number ID</div><div class="value" id="phone_number_id">—</div>
        <div class="label">Access Token</div><div class="value" id="access_token">—</div>
        <div class="label">Webhook Verify Token</div><div class="value" id="webhook_verify_token">—</div>
        <div class="label">Phone Number</div><div class="value" id="phone_number">—</div>
        <div class="label">User Name</div><div class="value" id="user_name">—</div>
        <div class="label">Email</div><div class="value" id="email">—</div>
      </div>
      
      <div style="margin-top: 16px; padding: 12px; background: #f8fafc; border-radius: 6px; border-left: 4px solid #10b981;">
        <h4 style="margin: 0 0 8px 0; color: #065f46; font-size: 14px;">📋 Next Steps</h4>
        <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 13px;">
          <li>Use the App ID and Access Token to make API calls</li>
          <li>Configure your webhook URL with the verify token</li>
          <li>Start sending messages using the Phone Number ID</li>
        </ul>
      </div>
    </div>
    <div id="no-data-message" style="text-align:center; padding:20px; color:#6b7280;">
      <p>No onboarding data received yet.</p>
      <p>Complete the onboarding process using the link above to see details here.</p>
    </div>
    <small class="muted">Values update only after Meta sends onboarding completion webhook (not message/status updates).</small>
    <div style="margin-top:12px"><button id="refresh" class="btn" style="background:#111">Refresh</button></div>
  </div>

<h2 style="margin-top:24px; font-size:16px">Latest Raw Payload</h2>
<pre id="raw">No payload yet.</pre>

<script>
async function fetchOnboarding() {
  try {
    const res = await fetch('/onboarding', { cache: 'no-store' });
    const data = await res.json();
    const latest = data.latest || {};
    const raw = data.raw || null;
    
    // Check if we have any meaningful onboarding data
    const hasOnboardingData = latest && (
      latest.app_id || 
      latest.waba_id || 
      latest.phone_number_id || 
      latest.access_token || 
      latest.webhook_verify_token || 
      latest.business_id || 
      latest.phone_number || 
      latest.user_name || 
      latest.email ||
      latest.event_type
    );
    
    // Show/hide appropriate sections
    const onboardingDataDiv = document.getElementById('onboarding-data');
    const noDataMessage = document.getElementById('no-data-message');
    
    if (hasOnboardingData) {
      onboardingDataDiv.style.display = 'block';
      noDataMessage.style.display = 'none';
      
      // Update the data fields
      const set = (id, val) => document.getElementById(id).textContent = val ?? '—';
      set('event_type', latest.event_type);
      set('onboarding_status', latest.onboarding_status);
      set('app_id', latest.app_id);
      set('waba_id', latest.waba_id);
      set('phone_number_id', latest.phone_number_id);
      set('access_token', latest.access_token);
      set('webhook_verify_token', latest.webhook_verify_token);
      set('business_id', latest.business_id);
      set('phone_number', latest.phone_number);
      set('user_name', latest.user_name);
      set('email', latest.email);
    } else {
      onboardingDataDiv.style.display = 'none';
      noDataMessage.style.display = 'block';
    }
    
    // Always show raw payload
    document.getElementById('raw').textContent = raw ? JSON.stringify(raw, null, 2) : 'No payload yet.';
  } catch (e) {
    console.error(e);
  }
}
document.getElementById('refresh').addEventListener('click', fetchOnboarding);
fetchOnboarding();
</script>
</body>
</html>`);
});

app.listen(PORT, () => {
	console.log(`Server is running on port ${PORT}`);
});


