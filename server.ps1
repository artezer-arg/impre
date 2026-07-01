# server.ps1
# Zebra Print Server & Folder Monitor
# Desarrollado nativamente en PowerShell 5.1 (sin dependencias externas)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "   ZEBRA PRINT SERVER & FILE MONITOR     " -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan

# 1. Configuración de Directorios e Inicialización
$ScriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($ScriptDir)) {
    $ScriptDir = Get-Location
}

$ConfigFile = Join-Path $ScriptDir "config.json"

# Helper para resolver rutas relativas o absolutas
function Resolve-ConfigPath($path, $defaultDir) {
    if ([string]::IsNullOrEmpty($path)) {
        return $defaultDir
    }
    if ([System.IO.Path]::IsPathRooted($path)) {
        try {
            $root = [System.IO.Path]::GetPathRoot($path)
            if (Test-Path $root) {
                return $path
            } else {
                Write-Host "Advertencia: La ruta configurada '$path' no es accesible (unidad '$root' no encontrada). Usando carpeta local: $defaultDir" -ForegroundColor Yellow
                return $defaultDir
            }
        } catch {
            return $defaultDir
        }
    }
    return Join-Path $ScriptDir $path
}

function Load-Config {
    if (Test-Path $ConfigFile) {
        $content = Get-Content -Path $ConfigFile -Raw -Encoding utf8
        return ConvertFrom-Json $content
    } else {
        throw "El archivo de configuración config.json no existe."
    }
}

$config = Load-Config

$PendingDir = Resolve-ConfigPath $config.folderSettings.pendingPath (Join-Path $ScriptDir "pending")
$PrintedDir = Resolve-ConfigPath $config.folderSettings.printedPath (Join-Path $ScriptDir "printed")
$LogsDir = Join-Path $ScriptDir "logs"
$WwwDir = Join-Path $ScriptDir "www"

# Asegurar existencia de las carpetas
foreach ($dir in @($PendingDir, $PrintedDir, $LogsDir, $WwwDir, (Join-Path $WwwDir "css"), (Join-Path $WwwDir "js"))) {
    if (-not (Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        Write-Host "Carpeta creada: $dir" -ForegroundColor Yellow
    }
}

$LogFile = Join-Path $LogsDir "print_history.jsonl"

# 2. Helper de C# para Envío RAW a Impresoras de Windows (USB/Cola Local)
$rawPrinterHelperCode = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
    }
    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);
    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);
    [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

    public static bool SendStringToPrinter(string szPrinterName, string szString) {
        IntPtr hPrinter = new IntPtr(0);
        DOCINFOA di = new DOCINFOA();
        bool bSuccess = false;
        di.pDocName = "Zebra ZPL Label";
        di.pDataType = "RAW";
        if (OpenPrinter(szPrinterName, out hPrinter, IntPtr.Zero)) {
            if (StartDocPrinter(hPrinter, 1, di)) {
                if (StartPagePrinter(hPrinter)) {
                    byte[] bytes = Encoding.UTF8.GetBytes(szString);
                    IntPtr pBytes = Marshal.AllocHGlobal(bytes.Length);
                    Marshal.Copy(bytes, 0, pBytes, bytes.Length);
                    Int32 dwWritten = 0;
                    bSuccess = WritePrinter(hPrinter, pBytes, bytes.Length, out dwWritten);
                    Marshal.FreeHGlobal(pBytes);
                    EndPagePrinter(hPrinter);
                }
                EndDocPrinter(hPrinter);
            }
            ClosePrinter(hPrinter);
        }
        return bSuccess;
    }
}
"@

try {
    Add-Type -TypeDefinition $rawPrinterHelperCode -ErrorAction SilentlyContinue
} catch {
    # Si ya está agregado en la sesión, omitimos el error
}

# 3. Funciones de Carga y Guardado de Configuración


function Save-Config($config) {
    $json = ConvertTo-Json $config -Depth 100
    Set-Content -Path $ConfigFile -Value $json -Encoding utf8
}

# 4. Motor de Generación ZPL desde JSON
function Convert-TemplateToZpl($template, $variables) {
    $zpl = "^XA`n"
    
    # Agregar comando de orientación o calibración si es necesario
    foreach ($el in $template.elements) {
        # Reemplazar variables dinámicas en el contenido del elemento
        $content = $el.content
        if ($null -ne $content) {
            foreach ($key in $variables.Keys) {
                $val = [string]$variables[$key]
                $content = $content.Replace("{{$key}}", $val)
            }
        }
        
        $x = [int]$el.x
        $y = [int]$el.y
        $rot = "N"
        if ($el.rotation -eq 90) { $rot = "R" }
        elseif ($el.rotation -eq 180) { $rot = "I" }
        elseif ($el.rotation -eq 270) { $rot = "B" }
        
        switch ($el.type) {
            "text" {
                $fontSize = [int]$el.fontSize
                $w = $fontSize
                if ($el.bold -eq $true) {
                    $w = [Math]::Round($fontSize * 1.1)
                }
                $zpl += "^FO$x,$y^A0$rot,$fontSize,$w^FD$content^FS`n"
            }
            "barcode" {
                $h = [int]$el.height
                $w = [int]$el.width
                $zpl += "^FO$x,$y^BY$w^BC$rot,$h,Y,N,N^FD$content^FS`n"
            }
            "qr" {
                $size = [int]$el.size # 1 a 10
                $zpl += "^FO$x,$y^BQN,$rot,$size^FDQA,$content^FS`n"
            }
            "rectangle" {
                $w = [int]$el.w
                $h = [int]$el.h
                $border = [int]$el.border
                $zpl += "^FO$x,$y^GB$w,$h,$border,B,0^FS`n"
            }
            "line" {
                $w = [int]$el.w
                $h = [int]$el.h
                if ($w -le 0) { $w = 1 }
                if ($h -le 0) { $h = 1 }
                $border = [int]$el.border
                $zpl += "^FO$x,$y^GB$w,$h,$border,B,0^FS`n"
            }
        }
    }
    $zpl += "^XZ"
    return $zpl
}

# 5. Funciones de Impresión (Red e USB)
function Send-ZplToNetworkPrinter($ipAddress, $port, $zpl) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $connectResult = $client.BeginConnect($ipAddress, $port, $null, $null)
        $wait = $connectResult.AsyncWaitHandle.WaitOne(3000, $false)
        if (-not $wait) {
            throw "Tiempo de espera de conexión agotado al conectar a la impresora Zebra en ${ipAddress}:${port}"
        }
        $client.EndConnect($connectResult)
        
        $stream = $client.GetStream()
        # Enviar en UTF-8
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($zpl)
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush()
        $stream.Close()
        $client.Close()
        return @{ "success" = $true }
    } catch {
        if ($client) { $client.Close() }
        return @{ "success" = $false; "error" = $_.Exception.Message }
    }
}

function Send-ZplToUsbPrinter($printerName, $zpl) {
    try {
        $success = [RawPrinterHelper]::SendStringToPrinter($printerName, $zpl)
        if ($success) {
            return @{ "success" = $true }
        } else {
            return @{ "success" = $false; "error" = "No se pudo enviar el trabajo a la cola de Windows '$printerName'. Asegúrese de que el nombre sea correcto." }
        }
    } catch {
        return @{ "success" = $false; "error" = $_.Exception.Message }
    }
}

function Send-ToPrinter($config, $zpl) {
    if ($config.printerSettings.mode -eq "network") {
        return Send-ZplToNetworkPrinter $config.printerSettings.ipAddress $config.printerSettings.port $zpl
    } else {
        return Send-ZplToUsbPrinter $config.printerSettings.usbPrinterName $zpl
    }
}

# 6. Motor de Parseo de Archivos TXT
function Parse-TxtFile($content, $prefix, $rules) {
    $normalized = $content -replace "`r`n", "`n" -replace "`r", "`n"
    $lines = $normalized.Split("`n")
    
    $variables = @{}
    
    $prefixRules = $rules.$prefix
    if ($null -eq $prefixRules) {
        # Si no hay reglas definidas para ese prefijo, devolvemos variables vacías
        return $variables
    }
    
    # Obtener de forma dinámica todas las variables configuradas en las reglas del prefijo
    $varNames = $prefixRules.psobject.Properties.Name
    foreach ($varName in $varNames) {
        $rule = $prefixRules.$varName
        if ($null -eq $rule) { continue }
        
        $val = ""
        switch ($rule.type) {
            "line" {
                $lineIdx = [int]$rule.line - 1
                if ($lineIdx -ge 0 -and $lineIdx -lt $lines.Count) {
                    $val = $lines[$lineIdx].Trim()
                }
            }
            "key_value" {
                $pattern = $rule.regex
                if ([string]::IsNullOrEmpty($pattern)) {
                    $pattern = $rule.delimiter # fallback
                }
                foreach ($line in $lines) {
                    if ($line -match $pattern) {
                        if ($Matches.Count -gt 1) {
                            $val = $Matches[1].Trim()
                        } else {
                            $val = $line.Substring($line.IndexOf($pattern) + $pattern.Length).Trim()
                        }
                        break
                    }
                }
            }
            "regex" {
                $pattern = $rule.regex
                if ($normalized -match $pattern) {
                    if ($Matches.Count -gt 1) {
                        $val = $Matches[1].Trim()
                    } else {
                        $val = $Matches[0].Trim()
                    }
                }
            }
            "delimiter" {
                $lineIdx = [int]$rule.line - 1
                $delim = $rule.delimiter
                $idx = $rule.index
                
                if ($lineIdx -ge 0 -and $lineIdx -lt $lines.Count) {
                    $line = $lines[$lineIdx]
                    if (-not [string]::IsNullOrEmpty($delim)) {
                        # Convert tab symbols
                        if ($delim -eq "\t" -or $delim -eq "`t") {
                            $delim = [char]9
                        }
                        
                        # PowerShell split
                        $parts = $line.Split([string[]]@($delim), [System.StringSplitOptions]::None)
                        
                        # Support comma-separated index join (e.g. "0,1")
                        if ([string]$idx -match ",") {
                            $idxs = ([string]$idx).Split(",")
                            $partsVal = @()
                            foreach ($i in $idxs) {
                                $intI = [int]$i
                                if ($intI -ge 0 -and $intI -lt $parts.Count) {
                                    $partsVal += $parts[$intI].Trim()
                                }
                            }
                            $val = $partsVal -join " "
                        } else {
                            $intI = [int]$idx
                            if ($intI -ge 0 -and $intI -lt $parts.Count) {
                                $val = $parts[$intI].Trim()
                            }
                        }
                    }
                }
            }
            "substring" {
                $lineIdx = 0
                if ($null -ne $rule.line) { $lineIdx = [int]$rule.line - 1 }
                
                $start = 0
                if ($null -ne $rule.start) { $start = [int]$rule.start }
                
                $len = 10
                if ($null -ne $rule.length) { $len = [int]$rule.length }
                
                if ($lineIdx -ge 0 -and $lineIdx -lt $lines.Count) {
                    $line = $lines[$lineIdx]
                    if ($start -ge 0 -and $start -lt $line.Length) {
                        if ($start + $len -le $line.Length) {
                            $val = $line.Substring($start, $len).Trim()
                        } else {
                            $val = $line.Substring($start).Trim()
                        }
                    }
                }
            }
        }
        $variables[$varName] = $val
    }
    
    return $variables
}

# 7. Gestión de Logs de Impresión
function Write-PrintLog($filename, $prefix, $variables, $zpl, $status, $errorMsg = "") {
    $logEntry = @{
        "timestamp" = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
        "filename" = $filename
        "prefix" = $prefix
        "variables" = $variables
        "zpl" = $zpl
        "status" = $status
        "error" = $errorMsg
    }
    $logJson = ConvertTo-Json $logEntry -Depth 10 -Compress
    Add-Content -Path $LogFile -Value $logJson -Encoding utf8
}

# Helper para interpolar variables en plantillas de texto
function Expand-TemplateVariables($templateText, $variables) {
    if ([string]::IsNullOrEmpty($templateText)) { return "" }
    
    $expanded = $templateText
    foreach ($key in $variables.Keys) {
        $val = [string]$variables[$key]
        $expanded = $expanded.Replace("{{$key}}", $val)
    }
    
    # Soporte para marca de tiempo genérica
    $timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $expanded = $expanded.Replace("{{timestamp}}", $timestamp)
    
    return $expanded
}

# 8. Procesador de Archivos de la Carpeta Watcher
function Process-File($fileInfo, $config) {
    $fileName = $fileInfo.Name
    Write-Host "Procesando archivo detectado: $fileName" -ForegroundColor Cyan
    
    # 1. Obtener las primeras 3 letras del nombre como prefijo
    $prefix = "DEFAULT"
    if ($fileName.Length -ge 3) {
        $prefix = $fileName.Substring(0, 3).ToUpper()
    }
    
    # 2. Leer contenido asegurando que el archivo no esté bloqueado (reintento de lectura rápida)
    $content = ""
    $readSuccess = $false
    for ($i = 0; $i -lt 10; $i++) {
        try {
            # Intentar abrir el archivo de forma exclusiva para garantizar que terminó de escribirse
            $stream = [System.IO.File]::Open($fileInfo.FullName, 'Open', 'Read', 'None')
            $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
            $content = $reader.ReadToEnd()
            $reader.Close()
            $stream.Close()
            $readSuccess = $true
            break
        } catch {
            Start-Sleep -Milliseconds 200
        }
    }
    
    if (-not $readSuccess) {
        Write-Host "No se pudo leer el archivo $fileName (está bloqueado por otro proceso)." -ForegroundColor Red
        return
    }
    
    # 3. Parsear
    $variables = Parse-TxtFile $content $prefix $config.rules
    
    # 4. Obtener plantilla activa
    $activeTemplateName = $config.activeTemplate
    $template = $config.templates.$activeTemplateName
    if ($null -eq $template) {
        # Fallback a plantilla default si no existe
        $template = $config.templates.default
    }
    
    # 5. Generar ZPL
    $zpl = Convert-TemplateToZpl $template $variables
    
    # Generar archivo TXT de salida/resultado si está configurado
    $outputSettings = $config.outputFileSettings
    if ($null -ne $outputSettings -and $outputSettings.enabled -eq $true) {
        try {
            # Resolver carpeta de destino
            $destDir = Resolve-ConfigPath $outputSettings.destinationPath (Join-Path $ScriptDir "sap")
            
            # Crear carpeta si no existe
            if (-not (Test-Path $destDir)) {
                New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                Write-Host "Carpeta de salida creada: $destDir" -ForegroundColor Yellow
            }
            
            # Interpolar nombre de archivo
            $outFilename = Expand-TemplateVariables $outputSettings.fileNameTemplate $variables
            # Reemplazar cualquier caracter inválido de archivo por si las dudas
            $invalidChars = [System.IO.Path]::GetInvalidFileNameChars()
            foreach ($char in $invalidChars) {
                if ($outFilename.Contains($char)) {
                    $outFilename = $outFilename.Replace($char, "_")
                }
            }
            
            # Asegurar extensión .txt
            if (-not $outFilename.EndsWith(".txt")) {
                $outFilename += ".txt"
            }
            
            # Interpolar contenido
            $outContent = Expand-TemplateVariables $outputSettings.contentTemplate $variables
            
            # Guardar el archivo
            $outputPath = Join-Path $destDir $outFilename
            Set-Content -Path $outputPath -Value $outContent -Encoding utf8
            Write-Host "Archivo de resultado de salida generado: $outputPath" -ForegroundColor Green
        } catch {
            Write-Warning "No se pudo generar el archivo TXT de resultado: $_"
        }
    }
    
    # 6. Imprimir
    Write-Host "Enviando etiqueta de $fileName a la impresora Zebra ($($config.printerSettings.mode))..." -ForegroundColor Cyan
    $printResult = Send-ToPrinter $config $zpl
    
    $status = "Success"
    $errMsg = ""
    if (-not $printResult.success) {
        $status = "Error"
        $errMsg = $printResult.error
        Write-Host "Error imprimiendo etiqueta de $fileName : $errMsg" -ForegroundColor Red
    } else {
        Write-Host "Etiqueta de $fileName impresa exitosamente." -ForegroundColor Green
    }
    
    # 7. Registrar en el historial de logs
    Write-PrintLog $fileName $prefix $variables $zpl $status $errMsg
    
    # 8. Mover el archivo procesado a la carpeta printed
    # Evitar colisión de nombres agregando timestamp
    $timestamp = (Get-Date -Format "yyyyMMdd_HHmmss")
    $newFileName = "printed_${timestamp}_${fileName}"
    
    $currentPrintedDir = Resolve-ConfigPath $config.folderSettings.printedPath (Join-Path $ScriptDir "printed")
    if (-not (Test-Path $currentPrintedDir)) {
        New-Item -ItemType Directory -Path $currentPrintedDir -Force | Out-Null
    }
    $destPath = Join-Path $currentPrintedDir $newFileName
    
    try {
        Move-Item -Path $fileInfo.FullName -Destination $destPath -Force
        Write-Host "Archivo movido a: $destPath" -ForegroundColor DarkGray
    } catch {
        Write-Host "No se pudo mover el archivo $($fileInfo.FullName) a la carpeta de procesados: $_" -ForegroundColor Red
    }
}

# 9. Servidor Web Helper para Respuestas
function Get-ContentType($extension) {
    switch ($extension) {
        ".html" { return "text/html; charset=utf-8" }
        ".htm" { return "text/html; charset=utf-8" }
        ".css" { return "text/css; charset=utf-8" }
        ".js" { return "application/javascript; charset=utf-8" }
        ".json" { return "application/json; charset=utf-8" }
        ".png" { return "image/png" }
        ".jpg" { return "image/jpeg" }
        ".jpeg" { return "image/jpeg" }
        ".gif" { return "image/gif" }
        ".svg" { return "image/svg+xml" }
        ".ico" { return "image/x-icon" }
        default { return "application/octet-stream" }
    }
}

function Get-RequestBody($request) {
    $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
    $body = $reader.ReadToEnd()
    $reader.Close()
    return $body
}

function Send-JsonResponse($response, $data, $statusCode = 200) {
    $json = ConvertTo-Json $data -Depth 10 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $response.StatusCode = $statusCode
    $response.ContentType = "application/json; charset=utf-8"
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.OutputStream.Close()
}

function Send-ErrorResponse($response, $message, $statusCode = 500) {
    $data = @{ "success" = $false; "error" = $message }
    Send-JsonResponse $response $data $statusCode
}

# 10. Inicialización del Servidor HTTP y Bucle Principal de Eventos
$config = Load-Config

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:9999/")

try {
    $Listener.Start()
    Write-Host "`nServidor Web y Backend escuchando en http://localhost:9999/" -ForegroundColor Green
    Write-Host "Monitoreando la carpeta de entrada: $PendingDir" -ForegroundColor Green
    Write-Host "Presione CTRL+C en esta consola para detener el servidor.`n" -ForegroundColor DarkYellow
} catch {
    Write-Host "ERROR: No se pudo iniciar el servidor HTTP en el puerto 9999. Es posible que el puerto esté en uso." -ForegroundColor Red
    Write-Host $_ -ForegroundColor Red
    Exit
}

# Iniciar la escucha asíncrona de peticiones HTTP
$AsyncResult = $Listener.BeginGetContext($null, $null)
$LastFolderCheck = [DateTime]::MinValue
$FolderCheckIntervalMs = 1500

$Running = $true
while ($Running) {
    # A. Manejo de Peticiones HTTP Entrantes (No bloqueante)
    if ($AsyncResult.IsCompleted) {
        try {
            $context = $Listener.EndGetContext($AsyncResult)
            $request = $context.Request
            $response = $context.Response
            $url = $request.Url.LocalPath
            $method = $request.HttpMethod
            
            # Rutas de API REST
            if ($url.StartsWith("/api/")) {
                if ($url -eq "/api/config") {
                    if ($method -eq "GET") {
                        # Recargar configuración fresca del disco para estar sincronizados
                        $config = Load-Config
                        Send-JsonResponse $response $config
                    }
                    elseif ($method -eq "POST") {
                        $body = Get-RequestBody $request
                        if (-not [string]::IsNullOrEmpty($body)) {
                            try {
                                $newConfig = ConvertFrom-Json $body
                                Save-Config $newConfig
                                $config = Load-Config # Recargar
                                Send-JsonResponse $response @{ "success" = $true }
                            } catch {
                                Send-ErrorResponse $response "JSON malformado: $_" 400
                            }
                        } else {
                            Send-ErrorResponse $response "Cuerpo de petición vacío" 400
                        }
                    }
                }
                elseif ($url -eq "/api/logs") {
                    if ($method -eq "GET") {
                        $logsList = @()
                        if (Test-Path $LogFile) {
                            $lines = Get-Content -Path $LogFile -Encoding utf8
                            # Leer en orden inverso (más recientes primero)
                            for ($i = $lines.Count - 1; $i -ge 0; $i--) {
                                if (-not [string]::IsNullOrEmpty($lines[$i])) {
                                    $logsList += ConvertFrom-Json $lines[$i]
                                    # Limitar logs a los últimos 100 para rendimiento
                                    if ($logsList.Count -ge 100) { break }
                                }
                            }
                        }
                        Send-JsonResponse $response $logsList
                    }
                }
                elseif ($url -eq "/api/print-test") {
                    if ($method -eq "POST") {
                        $body = Get-RequestBody $request
                        # El cuerpo contiene el ZPL directamente
                        $printResult = Send-ToPrinter $config $body
                        Send-JsonResponse $response $printResult
                    }
                }
                elseif ($url -eq "/api/manual-print-file") {
                    if ($method -eq "POST") {
                        $body = Get-RequestBody $request
                        if (-not [string]::IsNullOrEmpty($body)) {
                            try {
                                $data = ConvertFrom-Json $body
                                $logFilename = $data.filename
                                $logPrefix = $data.prefix
                                $logVariables = $data.variables
                                $logZpl = $data.zpl
                                
                                Write-Host "Re-impresión manual solicitada para el archivo: $logFilename" -ForegroundColor Cyan
                                $printResult = Send-ToPrinter $config $logZpl
                                
                                $status = "Success"
                                $errMsg = ""
                                if (-not $printResult.success) {
                                    $status = "Error"
                                    $errMsg = $printResult.error
                                    Write-Host "Error reimprimiendo: $errMsg" -ForegroundColor Red
                                } else {
                                    Write-Host "Re-impresión exitosa." -ForegroundColor Green
                                }
                                
                                # Registrar en logs
                                Write-PrintLog "reprint_$logFilename" $logPrefix $logVariables $logZpl $status $errMsg
                                Send-JsonResponse $response $printResult
                            } catch {
                                Send-ErrorResponse $response "JSON malformado: $_" 400
                            }
                        } else {
                            Send-ErrorResponse $response "Cuerpo de petición vacío" 400
                        }
                    }
                }
                elseif ($url -eq "/api/test-parse") {
                    if ($method -eq "POST") {
                        $body = Get-RequestBody $request
                        $data = ConvertFrom-Json $body
                        $content = $data.content
                        $prefix = $data.prefix.ToUpper()
                        
                        # Parsear con la configuración actual cargada en memoria
                        $parsedVariables = Parse-TxtFile $content $prefix $config.rules
                        Send-JsonResponse $response @{ "success" = $true; "variables" = $parsedVariables }
                    }
                }
                elseif ($url -eq "/api/printer-status") {
                    if ($method -eq "GET") {
                        $config = Load-Config # Recargar
                        if ($config.printerSettings.mode -eq "network") {
                            $ip = $config.printerSettings.ipAddress
                            $port = $config.printerSettings.port
                            # Intentar ping rápido / socket connect
                            $client = New-Object System.Net.Sockets.TcpClient
                            $connected = $false
                            try {
                                $connectResult = $client.BeginConnect($ip, $port, $null, $null)
                                $connected = $connectResult.AsyncWaitHandle.WaitOne(1000, $false)
                                if ($connected) { $client.EndConnect($connectResult) }
                                $client.Close()
                            } catch {
                                $connected = $false
                            }
                            Send-JsonResponse $response @{ "online" = $connected; "mode" = "network"; "target" = "${ip}:${port}" }
                        } else {
                            # USB Mode: Verificar si existe el nombre de la impresora en la lista del sistema
                            $name = $config.printerSettings.usbPrinterName
                            $printers = Get-WmiObject -Query "Select Name from Win32_Printer Where Name = '$name'"
                            $exists = $null -ne $printers
                            Send-JsonResponse $response @{ "online" = $exists; "mode" = "usb"; "target" = $name }
                        }
                    }
                }
                else {
                    Send-ErrorResponse $response "Endpoint no encontrado" 404
                }
            }
            # Servir Archivos Estáticos de la SPA (Carpeta www/)
            else {
                # Evitar travesía de directorios
                $sanitizedUrl = $url -replace "\.\.", ""
                if ($sanitizedUrl -eq "/") { $sanitizedUrl = "/index.html" }
                
                $filePath = Join-Path $WwwDir $sanitizedUrl
                
                if (Test-Path $filePath -PathType Leaf) {
                    $bytes = [System.IO.File]::ReadAllBytes($filePath)
                    $ext = [System.IO.Path]::GetExtension($filePath)
                    $contentType = Get-ContentType $ext
                    
                    $response.StatusCode = 200
                    $response.ContentType = $contentType
                    $response.ContentLength64 = $bytes.Length
                    $response.OutputStream.Write($bytes, 0, $bytes.Length)
                    $response.OutputStream.Close()
                } else {
                    # Si no encuentra el archivo estático, responder 404
                    $response.StatusCode = 404
                    $response.ContentType = "text/plain; charset=utf-8"
                    $errorBytes = [System.Text.Encoding]::UTF8.GetBytes("404 - Archivo no encontrado")
                    $response.OutputStream.Write($errorBytes, 0, $errorBytes.Length)
                    $response.OutputStream.Close()
                }
            }
        } catch {
            Write-Warning "Error al procesar petición HTTP: $_"
        }
        
        # Iniciar la escucha de la siguiente petición
        $AsyncResult = $Listener.BeginGetContext($null, $null)
    }
    
    # B. Escaneo Periódico de la Carpeta Pending (Monitoreo de Archivos TXT)
    $now = Get-Date
    if (($now - $LastFolderCheck).TotalMilliseconds -ge $FolderCheckIntervalMs) {
        $LastFolderCheck = $now
        
        try {
            $config = Load-Config
            $currentPendingDir = Resolve-ConfigPath $config.folderSettings.pendingPath (Join-Path $ScriptDir "pending")
            if (-not (Test-Path $currentPendingDir)) {
                New-Item -ItemType Directory -Path $currentPendingDir -Force | Out-Null
            }
            
            $files = [System.IO.Directory]::GetFiles($currentPendingDir, "*.txt")
            foreach ($filePath in $files) {
                $file = Get-Item -Path $filePath
                # Procesar archivo detectado
                Process-File $file $config
            }
        } catch {
            Write-Warning "Error al escanear la carpeta de archivos pendientes: $_"
        }
    }
    
    # C. Evitar Consumo de CPU al 100%
    Start-Sleep -Milliseconds 50
}

$Listener.Stop()
Write-Host "Servidor Web detenido." -ForegroundColor Red
