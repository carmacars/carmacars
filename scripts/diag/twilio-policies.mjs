const sid=(process.env.TWILIO_ACCOUNT_SID??'').trim(),tok=(process.env.TWILIO_AUTH_TOKEN??'').trim();
const a={authorization:`Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}`};
for(let u='https://trusthub.twilio.com/v1/Policies?PageSize=50';u;){const r=await (await fetch(u,{headers:a})).json();for(const x of r.results??[])if(/customer|profile/i.test(x.friendly_name))console.log('POL',x.sid,x.friendly_name);u=r.meta?.next_page_url??null;}
