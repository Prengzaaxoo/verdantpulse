#pragma once
// คัดลอกไฟล์นี้เป็น secrets.h แล้วใส่ค่าจริง (secrets.h ถูกกันไม่ให้ขึ้น GitHub ด้วย .gitignore)
// วิธีง่ายสุด: หน้าเว็บ > อุปกรณ์ > เพิ่มอุปกรณ์ > คัดลอกโค้ด แล้ววางทับทั้งไฟล์

// ข้อมูล Wi-Fi ของคุณ (ESP32 รองรับเฉพาะ 2.4 GHz)
#define WIFI_SSID       "ชื่อ-WiFi"
#define WIFI_PASSWORD   "รหัส-WiFi"

// ข้อมูลอุปกรณ์จาก VerdantPulse
#define DEVICE_ID       "vp-xxxxxxxx"
#define DEVICE_EMAIL    "vp-xxxxxxxx-xxxxxx@device.example.com"
#define DEVICE_PASSWORD "รหัสที่เว็บสร้างให้"

// ข้อมูล Firebase (ไม่ต้องมี / ปิดท้าย)
#define FIREBASE_API_KEY "ใส่-apiKey"
#define FIREBASE_DB_URL  "https://ชื่อโปรเจกต์-default-rtdb.asia-southeast1.firebasedatabase.app"
