// Test script for date parsing fix
const axios = require('axios');

const BASE_URL = 'http://localhost:3000';

async function testDateParsing() {
    console.log('🧪 Testing Date Parsing Fix\n');

    const sessionId = `test_${Date.now()}`;

    try {
        // Step 1: Request appointment booking
        console.log('1️⃣ Requesting appointment booking...');
        let res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: 'بدي احجز موعد'
        });
        console.log('✅', res.data.message);

        // Step 2: Provide ID
        console.log('\n2️⃣ Providing ID...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: '2322778015'
        });
        console.log('✅', res.data.message);

        // Step 3: Provide phone
        console.log('\n3️⃣ Providing phone...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: '231677349'
        });
        console.log('✅', res.data.message);

        // Step 4: Provide OTP
        console.log('\n4️⃣ Providing OTP...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: '503688'
        });
        console.log('✅', res.data.message);

        // Step 5: Request marital status change
        console.log('\n5️⃣ Requesting marital status change...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: 'تغيير الحالة لطلاق'
        });
        console.log('✅', res.data.message);

        // Step 6: Specify citizens
        console.log('\n6️⃣ Specifying citizens...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: 'مواطنين'
        });
        console.log('✅ Stage:', res.data.stage);
        console.log('✅', res.data.message);

        // Step 7: Provide date (THE FIX TEST)
        console.log('\n7️⃣ Providing date "31 واحد" (THE FIX TEST)...');
        res = await axios.post(`${BASE_URL}/decision/next`, {
            sessionId,
            text: '31 واحد'
        });
        console.log('✅ Stage:', res.data.stage);
        console.log('✅', res.data.message);

        if (res.data.stage === 'TIME') {
            console.log('\n🎉 SUCCESS! Date was parsed correctly and moved to TIME stage!');
        } else if (res.data.message.includes('ما فهمت')) {
            console.log('\n❌ FAILED! Still showing "didn\'t understand" message');
        } else {
            console.log('\n⚠️ Unexpected response');
        }

    } catch (error) {
        console.error('❌ Error:', error.message);
        if (error.response) {
            console.error('Response:', error.response.data);
        }
    }
}

testDateParsing();
