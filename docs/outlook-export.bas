' Outlook calendar export for the CRM.
' Paste this into a module in Outlook (Alt+F11), replacing the earlier version,
' then run ExportCalendarToJson. It only reads your calendar and writes one file.
' In the CRM: press Outlook in the toolbar and pick the file.
Option Explicit

' Where the file goes. Leave empty for your Desktop.
Private Const OUTPUT_FOLDER As String = ""
Private Const FILE_NAME As String = "outlook_calendar.json"
Private Const DAYS_BACK As Long = 7
Private Const DAYS_FORWARD As Long = 14

Public Sub ExportCalendarToJson()
    Dim cal As Outlook.Folder, calItems As Outlook.Items, found As Outlook.Items
    Dim obj As Object, appt As Outlook.AppointmentItem
    Dim fromDate As Date, toDate As Date
    Dim json As String, sep As String, folderPath As String, filePath As String
    Dim eventCount As Long

    Set cal = Application.GetNamespace("MAPI").GetDefaultFolder(olFolderCalendar)
    fromDate = DateAdd("d", -DAYS_BACK, Date)
    toDate = DateAdd("d", DAYS_FORWARD + 1, Date)

    Set calItems = cal.Items
    calItems.IncludeRecurrences = True      ' expand recurring meetings into instances
    calItems.Sort "[Start]"
    Set found = calItems.Restrict("[Start] >= '" & Format(fromDate, "ddddd h:nn AM/PM") & _
        "' AND [Start] < '" & Format(toDate, "ddddd h:nn AM/PM") & "'")

    For Each obj In found
        If TypeName(obj) = "AppointmentItem" Then
            Set appt = obj
            json = json & sep & BuildEventJson(appt)
            sep = "," & vbCrLf
            eventCount = eventCount + 1
        End If
    Next obj

    ' The CRM uses these dates to notice meetings that left your calendar.
    json = "{" & vbCrLf & _
        "  ""exportedAt"": """ & IsoDate(Now) & """," & vbCrLf & _
        "  ""from"": """ & IsoDate(fromDate) & """," & vbCrLf & _
        "  ""to"": """ & IsoDate(DateAdd("n", -1, toDate)) & """," & vbCrLf & _
        "  ""events"": [" & vbCrLf & json & vbCrLf & "  ]" & vbCrLf & "}"

    folderPath = OUTPUT_FOLDER
    If folderPath = "" Then folderPath = CreateObject("WScript.Shell").SpecialFolders("Desktop")
    If Right$(folderPath, 1) <> "\" Then folderPath = folderPath & "\"
    filePath = folderPath & FILE_NAME
    WriteUtf8 filePath, json

    MsgBox "Exported " & eventCount & " events to " & filePath, vbInformation
End Sub

Private Function BuildEventJson(appt As Outlook.AppointmentItem) As String
    Dim s As String, isCancelled As Boolean
    isCancelled = (appt.MeetingStatus = olMeetingCanceled Or appt.MeetingStatus = olMeetingReceivedAndCanceled)
    s = "  {" & vbCrLf
    s = s & "    ""entryId"": """ & JsonEscape(appt.EntryID) & """," & vbCrLf
    s = s & "    ""recurring"": " & JsonBool(appt.IsRecurring) & "," & vbCrLf
    s = s & "    ""cancelled"": " & JsonBool(isCancelled) & "," & vbCrLf
    s = s & "    ""lastModified"": """ & IsoDate(appt.LastModificationTime) & """," & vbCrLf
    s = s & "    ""categories"": """ & JsonEscape(appt.Categories) & """," & vbCrLf
    s = s & "    ""subject"": """ & JsonEscape(appt.Subject) & """," & vbCrLf
    s = s & "    ""start"": """ & IsoDate(appt.Start) & """," & vbCrLf
    s = s & "    ""end"": """ & IsoDate(appt.End) & """," & vbCrLf
    s = s & "    ""allDay"": " & JsonBool(appt.AllDayEvent) & "," & vbCrLf
    s = s & "    ""location"": """ & JsonEscape(appt.Location) & """," & vbCrLf
    s = s & "    ""organizer"": """ & JsonEscape(appt.Organizer) & """," & vbCrLf
    s = s & "    ""requiredAttendees"": " & AttendeesJson(appt, olRequired) & "," & vbCrLf
    s = s & "    ""optionalAttendees"": " & AttendeesJson(appt, olOptional) & vbCrLf
    BuildEventJson = s & "  }"
End Function

Private Function AttendeesJson(appt As Outlook.AppointmentItem, rcptType As Long) As String
    Dim r As Outlook.Recipient, s As String, sep As String
    For Each r In appt.Recipients
        If r.Type = rcptType Then
            s = s & sep & "{""name"": """ & JsonEscape(r.Name) & """, ""email"": """ & JsonEscape(GetSmtp(r)) & """}"
            sep = ", "
        End If
    Next r
    AttendeesJson = "[" & s & "]"
End Function

Private Function GetSmtp(r As Outlook.Recipient) As String
    Const PR_SMTP As String = "http://schemas.microsoft.com/mapi/proptag/0x39FE001E"
    On Error Resume Next
    GetSmtp = r.PropertyAccessor.GetProperty(PR_SMTP)
    If Err.Number <> 0 Or GetSmtp = "" Then GetSmtp = r.Address
    On Error GoTo 0
End Function

Private Function JsonBool(ByVal b As Boolean) As String
    If b Then JsonBool = "true" Else JsonBool = "false"
End Function

Private Function IsoDate(ByVal d As Date) As String
    IsoDate = Format(d, "yyyy\-mm\-dd") & "T" & Format(d, "hh\:nn\:ss")
End Function

Private Function JsonEscape(ByVal s As String) As String
    Dim i As Long
    s = Replace(s, "\", "\\")
    s = Replace(s, """", "\""")
    s = Replace(s, vbCrLf, "\n")
    s = Replace(s, vbCr, "\n")
    s = Replace(s, vbLf, "\n")
    s = Replace(s, vbTab, "\t")
    For i = 0 To 31
        s = Replace(s, Chr$(i), " ")
    Next i
    JsonEscape = s
End Function

' UTF-8, so accents in names survive.
Private Sub WriteUtf8(ByVal filePath As String, ByVal text As String)
    Dim stm As Object
    Set stm = CreateObject("ADODB.Stream")
    stm.Type = 2
    stm.Charset = "utf-8"
    stm.Open
    stm.WriteText text
    stm.SaveToFile filePath, 2
    stm.Close
End Sub
