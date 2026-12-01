 // This is the complete code for your Google Apps Script project.
 // Go to script.google.com, open your project, and replace the content of `code.gs` with this.
 
 const AUTH_TOKEN = "NML_Secure_2024_!_7890"; // Must match GAS_AUTH_TOKEN in config.js

 function response(obj) {
   return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
 }

 function doPost(e) {
   try {
     var params = JSON.parse(e.postData.contents);
     
     // Simple Token Validation
     if (params.token !== AUTH_TOKEN) {
       return response({ result: 'error', error: 'Unauthorized: Missing or invalid authentication token.' });
     }

     var action = params.action;
 
     if (action === 'upload') {
       return handleFileUpload(params);
     } else if (action === 'email') {
       return handleEmailSending(params);
     } else if (action === 'getUsage') {
       var usageData = getDriveUsage();
       return ContentService.createTextOutput(JSON.stringify({
         result: "success",
         usage: usageData
       })).setMimeType(ContentService.MimeType.JSON);
     } else if (action === 'deleteFolder') {
       return handleDeleteFolder(params);
     } else {
       throw new Error("Invalid request. Missing 'action' parameter.");
     }
 
   } catch (error) {
     // --- IMPROVED ERROR HANDLING ---
     var errorMsg = 'Unknown error';
     var errorStack = 'No stack available';
     if (typeof error === 'object' && error !== null) {
         errorMsg = error.message || JSON.stringify(error);
         errorStack = error.stack || 'No stack available';
     } else {
         errorMsg = String(error);
     }
     Logger.log("Caught Error in doPost: " + errorMsg + " | Stack: " + errorStack);
     
     return response({
       result: "error", 
       error: errorMsg,
       stack: errorStack
     });
   }
 }
 
 function getDriveUsage() {
   var totalSize = 0;
   var rootFolder = DriveApp.getRootFolder();
   var appFolders = ["quote_attachments", "chatbot_uploads", "chat_images", "quote_pdfs"];
 
   function getFolderSize(folder) {
     var size = 0;
     var files = folder.getFiles();
     while (files.hasNext()) {
       size += files.next().getSize();
     }
     
     var subFolders = folder.getFolders();
     while (subFolders.hasNext()) {
       size += getFolderSize(subFolders.next());
     }
     return size;
   }
   
   appFolders.forEach(function(folderName) {
     var folders = rootFolder.getFoldersByName(folderName);
     if (folders.hasNext()) {
       totalSize += getFolderSize(folders.next());
     }
   });
   
   return {
     totalBytes: totalSize
   };
 }
 
 function handleDeleteFolder(params) {
     var folderPath = params.folderPath;
     if (!folderPath) {
         throw new Error("folderPath is required for deletion.");
     }
     
     var parts = folderPath.split("/");
     var folder = DriveApp.getRootFolder();
     var folderFound = true;
     for (var i = 0; i < parts.length; i++) {
         var part = parts[i];
         if (!part) continue;
         var folders = folder.getFoldersByName(part);
         if (folders.hasNext()) {
             folder = folders.next();
         } else {
             folderFound = false;
             break;
         }
     }
     
     if (folderFound && folder.getOwner().getEmail() === Session.getEffectiveUser().getEmail()) { // Safety check
         folder.setTrashed(true);
         return ContentService.createTextOutput(JSON.stringify({
             result: "success",
             message: `Folder '${folderPath}' moved to trash.`
         })).setMimeType(ContentService.MimeType.JSON);
     } else {
         return ContentService.createTextOutput(JSON.stringify({
             result: "success",
             message: `Folder '${folderPath}' not found or permission denied.`
         })).setMimeType(ContentService.MimeType.JSON);
     }
 }
 
function handleFileUpload(params) {
    
    // Validate file type
    var allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
    var mimeType = params.mimeType || 'application/octet-stream';
    if (allowedMimeTypes.indexOf(mimeType) === -1) {
      throw new Error("Invalid file type: '" + mimeType + "' is not allowed. Allowed types: JPEG, PNG, GIF, WebP, PDF.");
    }
    
    // Validate file size (max 10MB)
    var fileContent = params.file;
    var fileSizeBytes = Math.round((fileContent.length * 3) / 4); // approximate base64 decoded size
    var MAX_SIZE = 10 * 1024 * 1024; // 10MB
    if (fileSizeBytes > MAX_SIZE) {
      throw new Error("File too large: " + Math.round(fileSizeBytes / (1024 * 1024)) + "MB. Maximum allowed is 10MB.");
    }
    
    var data = params.file.split(',')[1];
    var blob = Utilities.newBlob(Utilities.base64Decode(data), mimeType, params.fileName);
    var folder = getOrCreateFolder(params.folderPath || "uploads");
    
    var file = folder.createFile(blob);
    
    // Allow anyone with the link to view — required so thumbnail URLs work for staff/customers
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    return ContentService.createTextOutput(JSON.stringify({
      result: "success",
      url: file.getUrl(),
      id: file.getId()
    })).setMimeType(ContentService.MimeType.JSON);
  }
  
 
 function handleEmailSending(params) {
   try {
     var to = params.to;
     var subject = params.subject;
     var htmlBody = params.htmlBody;
     var attachmentsData = params.attachments || [];
 
     var blobs = [];
     if (attachmentsData.length > 0) {
       blobs = attachmentsData.map(function(att) {
         if (att.id) {
           // Fetch directly from Drive using its ID
           var fileBlob = DriveApp.getFileById(att.id).getBlob();
           fileBlob.setName(att.fileName);
           return fileBlob;
         } else if (att.data) {
           // Base64-encoded file sent directly from the client (preferred — no 3rd-party fetch)
           var raw = att.data.indexOf(',') !== -1 ? att.data.split(',')[1] : att.data;
           var decoded = Utilities.base64Decode(raw);
           return Utilities.newBlob(decoded, att.mimeType || 'application/octet-stream', att.fileName);
         } else if (att.url) {
           // Legacy URL fallback
           var fileBlob = UrlFetchApp.fetch(att.url).getBlob();
           fileBlob.setName(att.fileName);
           return fileBlob;
         }
         return null;
       }).filter(function(b) { return b !== null; });
     }
 
     var options = {
       htmlBody: htmlBody,
       attachments: blobs
     };
 
     GmailApp.sendEmail(to, subject, "", options);
 
     return ContentService.createTextOutput(JSON.stringify({
       result: "success"
     })).setMimeType(ContentService.MimeType.JSON);
 
   } catch (error) {
     // This will catch errors and pass them to the main doPost catch block
     Logger.log("Error in handleEmailSending: " + error.toString());
     throw error;
   }
 }
 function getOrCreateFolder(path) {
   var parts = path.split("/");
   var folder = DriveApp.getRootFolder();
   
   for (var i = 0; i < parts.length; i++) {
     var part = parts[i];
     if (!part) continue;
     
     var folders = folder.getFoldersByName(part);
     if (folders.hasNext()) {
       folder = folders.next();
     } else {
       folder = folder.createFolder(part);
     }
   }
   return folder;
 }

// Run installDailyAnalystReminderTrigger() once from the Apps Script editor.
// Script Properties required: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
function installDailyAnalystReminderTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function(trigger) { return trigger.getHandlerFunction() === 'sendPendingAnalystReminders'; })
    .forEach(function(trigger) { ScriptApp.deleteTrigger(trigger); });
  ScriptApp.newTrigger('sendPendingAnalystReminders').timeBased().everyDays(1)
    .atHour(8).inTimezone('Asia/Manila').create();
}

function sendPendingAnalystReminders() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var base = props.getProperty('SUPABASE_URL');
    var key = props.getProperty('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !key) throw new Error('Supabase Script Properties are not configured.');
    base = base.replace(/\/$/, '');
    var headers = { apikey: key, Authorization: 'Bearer ' + key };
    function readRows(path) {
      var response = UrlFetchApp.fetch(base + '/rest/v1/' + path, { headers: headers, muteHttpExceptions: true });
      if (response.getResponseCode() !== 200) throw new Error('Supabase query failed: ' + response.getResponseCode());
      return JSON.parse(response.getContentText());
    }
    var config = readRows('staff_config?id=eq.staff_config&select=labs')[0] || {};
    var labs = config.labs || {};
    var byEmail = {};
    var cutoff = Date.now() - 48 * 60 * 60 * 1000;
    for (var offset = 0; ; offset += 500) {
      var quotes = readRows('quotations?select=id,createdAt,customerName,equipment&isArchived=eq.false&status=not.in.%28Completed%2CCanceled%29&limit=500&offset=' + offset);
      quotes.forEach(function(quote) {
        if (new Date(quote.createdAt).getTime() > cutoff) return;
        (quote.equipment || []).forEach(function(item) {
          if (item.isNotOffered || item.isReady) return;
          var services = item.services || [];
          var pending = services.filter(function(service) { return !service.isReady && service.serviceOffered !== false; });
          if (services.length && !pending.length) return;
          var assigned = Array.isArray(item.assignedStaff) ? item.assignedStaff : (item.assignedStaff ? [item.assignedStaff] : []);
          assigned.forEach(function(email) {
            var lab = labs[email.toLowerCase()];
            if (lab && services.length && !pending.some(function(service) { return (service.laboratory || item.laboratory) === lab; })) return;
            (byEmail[email] = byEmail[email] || []).push({ quoteId: quote.id, name: item.name || 'Unnamed Item' });
          });
        });
      });
      if (quotes.length < 500) break;
    }

    function safe(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    var today = Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd');
    Object.keys(byEmail).forEach(function(email) {
      // ponytail: one property per analyst; use a DB delivery table if the staff roster grows substantially.
      var sentKey = 'pending_reminder_' + email.toLowerCase();
      if (props.getProperty(sentKey) === today) return;
      var rows = byEmail[email].map(function(entry) {
        return '<li><strong>' + safe(entry.quoteId) + '</strong>: ' + safe(entry.name) + '</li>';
      }).join('');
      try {
        GmailApp.sendEmail(email, 'NMLPhil: Pending quotation items', 'You have pending quotation items.', {
          htmlBody: '<p>These assigned items are not yet ready:</p><ul>' + rows + '</ul><p>Please open the NML quotation system to review them.</p>'
        });
        props.setProperty(sentKey, today);
      } catch (error) {
        Logger.log('Pending reminder failed for ' + email + ': ' + error.message);
      }
    });
  } finally {
    lock.releaseLock();
  }
}
