// app.js - Lógica Principal del Panel ZebraLink & Conexión con API Backend

document.addEventListener('DOMContentLoaded', () => {
    // 1. Instanciar el Diseñador de Etiquetas
    const designer = new ZebraLabelDesigner('designer-canvas');
    
    // Enlazar control de Zoom del lienzo
    const selectZoom = document.getElementById('select-zoom');
    if (selectZoom) {
        selectZoom.value = designer.zoom;
        selectZoom.addEventListener('change', (e) => {
            designer.zoom = parseFloat(e.target.value);
            designer.updateCanvasStyleSize();
            designer.draw();
        });
    }
    
    // Control de Tema Claro/Oscuro
    const btnThemeToggle = document.getElementById('btn-theme-toggle');
    const themeIcon = document.getElementById('theme-toggle-icon');
    const themeText = document.getElementById('theme-toggle-text');
    
    if (!localStorage.getItem('theme')) {
        localStorage.setItem('theme', 'dark');
    }
    
    function applyTheme() {
        const theme = localStorage.getItem('theme');
        if (theme === 'dark') {
            document.body.classList.add('dark-theme');
            if (themeIcon) themeIcon.innerText = 'light_mode';
            if (themeText) themeText.innerText = 'Modo Claro';
        } else {
            document.body.classList.remove('dark-theme');
            if (themeIcon) themeIcon.innerText = 'dark_mode';
            if (themeText) themeText.innerText = 'Modo Oscuro';
        }
    }
    
    if (btnThemeToggle) {
        btnThemeToggle.addEventListener('click', () => {
            const currentTheme = localStorage.getItem('theme');
            const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
            localStorage.setItem('theme', newTheme);
            applyTheme();
        });
    }
    applyTheme();
    
    // Variables de Estado Global Frontend
    let globalConfig = null;
    let currentRulePrefix = "PRD";
    let isPrinterOnline = false;
    
    // Elementos del DOM
    const elTabs = document.querySelectorAll('.nav-btn');
    const elTabContents = document.querySelectorAll('.tab-content');
    const elPrinterIndicator = document.getElementById('printer-indicator');
    const elPrinterIndicatorText = document.getElementById('printer-indicator-text');
    const elPrinterIndicatorDetails = document.getElementById('printer-indicator-details');
    
    // 2. Control de Pestañas (Navegación)
    elTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetTab = tab.getAttribute('data-tab');
            
            elTabs.forEach(t => t.classList.remove('active'));
            elTabContents.forEach(content => content.classList.remove('active'));
            
            tab.classList.add('active');
            const targetEl = document.getElementById(targetTab);
            if (targetEl) {
                targetEl.classList.add('active');
            }
            
            // Acciones adicionales al cambiar de pestaña
            if (targetTab === 'tab-dashboard') {
                loadLogs();
                checkPrinterStatus();
            } else if (targetTab === 'tab-designer') {
                setTimeout(() => designer.draw(), 50); // Redibujar canvas por si cambió el display
            }
        });
    });

    // 3. Sub-Pestañas del Diseñador (Código ZPL vs Vista Previa Labelary)
    const elSubTabs = document.querySelectorAll('.b-tab');
    const elSubTabContents = document.querySelectorAll('.subtab-content');
    
    elSubTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetSubTab = tab.getAttribute('data-subtab');
            
            elSubTabs.forEach(t => t.classList.remove('active'));
            elSubTabContents.forEach(c => c.classList.remove('active'));
            
            tab.classList.add('active');
            document.getElementById(targetSubTab).classList.add('active');
            
            if (targetSubTab === 'subtab-labelary') {
                renderLabelaryPreview();
            }
        });
    });

    // 4. Copiar variables dinámicas al portapapeles al hacer clic
    document.querySelectorAll('.var-badge').forEach(badge => {
        badge.addEventListener('click', () => {
            const variable = badge.getAttribute('data-var');
            const contentInput = document.getElementById('prop-content');
            
            if (document.getElementById('properties-form').style.display !== 'none' && contentInput) {
                // Insertar la variable en el cursor o al final del input de contenido
                const start = contentInput.selectionStart;
                const end = contentInput.selectionEnd;
                const text = contentInput.value;
                const before = text.substring(0, start);
                const after  = text.substring(end, text.length);
                
                contentInput.value = before + variable + after;
                contentInput.focus();
                
                // Forzar actualización del canvas
                designer.applySidebarChanges();
            } else {
                // Si no hay elemento seleccionado, copiar al portapapeles
                navigator.clipboard.writeText(variable).then(() => {
                    const originalText = badge.innerHTML;
                    badge.innerHTML = "¡Copiado!";
                    badge.style.borderColor = "var(--accent-green)";
                    setTimeout(() => {
                        badge.innerHTML = originalText;
                        badge.style.borderColor = "var(--glass-border)";
                    }, 1200);
                });
            }
        });
    });

    // 5. Vincular Formulario de Propiedades en tiempo real
    const propForm = document.getElementById('properties-form');
    propForm.addEventListener('input', () => {
        designer.applySidebarChanges();
    });
    
    document.getElementById('prop-bold').addEventListener('change', () => {
        designer.applySidebarChanges();
    });
    
    document.getElementById('prop-rotation').addEventListener('change', () => {
        designer.applySidebarChanges();
    });

    document.getElementById('btn-delete-element').addEventListener('click', () => {
        designer.deleteSelectedElement();
    });

    // 6. Vincular Botones de Herramientas del Diseñador
    document.getElementById('tool-text').addEventListener('click', () => designer.addElement('text'));
    document.getElementById('tool-barcode').addEventListener('click', () => designer.addElement('barcode'));
    document.getElementById('tool-qr').addEventListener('click', () => designer.addElement('qr'));
    document.getElementById('tool-rect').addEventListener('click', () => designer.addElement('rectangle'));
    document.getElementById('tool-line').addEventListener('click', () => designer.addElement('line'));

    // 7. Lógica de Comunicación con la API del Backend (Cargar Configuración)
    async function loadConfig() {
        try {
            const res = await fetch('/api/config');
            if (!res.ok) throw new Error("Error cargando config.");
            globalConfig = await res.ok ? await res.json() : null;
            
            if (globalConfig) {
                // Cargar campos de configuración de impresora
                document.getElementById('set-print-mode').value = globalConfig.printerSettings.mode;
                document.getElementById('set-print-ip').value = globalConfig.printerSettings.ipAddress;
                document.getElementById('set-print-port').value = globalConfig.printerSettings.port;
                document.getElementById('set-print-usb-name').value = globalConfig.printerSettings.usbPrinterName;
                document.getElementById('set-print-dpi').value = globalConfig.printerSettings.dpi;
                document.getElementById('set-label-width').value = globalConfig.printerSettings.labelWidthMm || 100;
                document.getElementById('set-label-height').value = globalConfig.printerSettings.labelHeightMm || 76;
                
                // Actualizar visualizaciones de DPI y modos
                togglePrinterModeGroups(globalConfig.printerSettings.mode);
                updateDpiLabelDimensions();
                
                // Mostrar y cargar rutas en configuración
                if (!globalConfig.folderSettings) {
                    globalConfig.folderSettings = {
                        pendingPath: "pending",
                        printedPath: "printed"
                    };
                }
                document.getElementById('set-pending-dir').value = globalConfig.folderSettings.pendingPath || "pending";
                document.getElementById('set-printed-dir').value = globalConfig.folderSettings.printedPath || "printed";
                document.getElementById('info-logs-file').innerText = `C:\\Users\\nramirez\\.gemini\\antigravity\\scratch\\TXTtoPrint\\logs\\print_history.jsonl`;
                
                const pendingPathDisplay = document.getElementById('stat-pending-path');
                if (pendingPathDisplay) {
                    pendingPathDisplay.innerText = globalConfig.folderSettings.pendingPath;
                }
                
                // Cargar plantillas de etiquetas
                populateTemplateDropdown();
                
                // Cargar diseñador con la plantilla activa
                const activeTemplate = globalConfig.templates[globalConfig.activeTemplate] || globalConfig.templates.default;
                designer.setTemplate(activeTemplate);
                
                // Cargar tabla de prefijos y reglas de extracción
                populatePrefixesList();
                
                // Cargar dropdown de prefijos del simulador del diseñador
                populateDesignerPrefixDropdown();
                
                // Inicializar variables dinámicas y mockVariables
                updateMockVariables();
                populateDesignerVariables();
                
                // Inicializar configuraciones del archivo de salida TXT
                if (typeof initOutputFileSettings === 'function') {
                    initOutputFileSettings();
                }
                
                // Verificar impresora
                checkPrinterStatus();
            }
        } catch (e) {
            console.error("Error al cargar la configuración: ", e);
        }
    }

    // Toggle de grupos de impresión TCP vs USB
    function togglePrinterModeGroups(mode) {
        if (mode === 'network') {
            document.getElementById('settings-group-network').style.display = 'block';
            document.getElementById('settings-group-usb').style.display = 'none';
        } else {
            document.getElementById('settings-group-network').style.display = 'none';
            document.getElementById('settings-group-usb').style.display = 'block';
        }
    }

    document.getElementById('set-print-mode').addEventListener('change', (e) => {
        togglePrinterModeGroups(e.target.value);
    });

    // Calcular y actualizar etiquetas de DPI/Dots en tiempo real
    function updateDpiLabelDimensions() {
        const dpi = parseInt(document.getElementById('set-print-dpi').value);
        const wMm = parseFloat(document.getElementById('set-label-width').value) || 100;
        const hMm = parseFloat(document.getElementById('set-label-height').value) || 76;
        
        // Fórmulas de Dots: mm * (DPI / 25.4)
        const wDots = Math.round(wMm * (dpi / 25.4));
        const hDots = Math.round(hMm * (dpi / 25.4));
        
        document.getElementById('lbl-dpi-w').innerText = wDots;
        document.getElementById('lbl-dpi-h').innerText = hDots;
        
        return { wDots, hDots };
    }

    ['set-print-dpi', 'set-label-width', 'set-label-height'].forEach(id => {
        document.getElementById(id).addEventListener('input', updateDpiLabelDimensions);
    });

    // Guardar Configuración de Impresora
    document.getElementById('form-printer-settings').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const { wDots, hDots } = updateDpiLabelDimensions();
        
        globalConfig.printerSettings.mode = document.getElementById('set-print-mode').value;
        globalConfig.printerSettings.ipAddress = document.getElementById('set-print-ip').value;
        globalConfig.printerSettings.port = parseInt(document.getElementById('set-print-port').value) || 9100;
        globalConfig.printerSettings.usbPrinterName = document.getElementById('set-print-usb-name').value;
        globalConfig.printerSettings.dpi = parseInt(document.getElementById('set-print-dpi').value);
        globalConfig.printerSettings.labelWidthMm = parseFloat(document.getElementById('set-label-width').value);
        globalConfig.printerSettings.labelHeightMm = parseFloat(document.getElementById('set-label-height').value);
        
        // Ajustar el tamaño del template actual
        const activeName = globalConfig.activeTemplate;
        globalConfig.templates[activeName].width = wDots;
        globalConfig.templates[activeName].height = hDots;
        
        designer.template.width = wDots;
        designer.template.height = hDots;
        designer.adjustCanvasSize();
        designer.draw();
        
        await saveGlobalConfig();
        showNotification("Configuración de impresora guardada exitosamente.", "success");
    });

    // Guardar Configuración de Directorios
    document.getElementById('form-directory-settings').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (!globalConfig.folderSettings) {
            globalConfig.folderSettings = {};
        }
        
        globalConfig.folderSettings.pendingPath = document.getElementById('set-pending-dir').value.trim();
        globalConfig.folderSettings.printedPath = document.getElementById('set-printed-dir').value.trim();
        
        showNotification("Guardando configuración de rutas...", "info");
        const success = await saveGlobalConfig();
        if (success) {
            showNotification("Rutas locales del sistema guardadas exitosamente.", "success");
            const pendingPathDisplay = document.getElementById('stat-pending-path');
            if (pendingPathDisplay) {
                pendingPathDisplay.innerText = globalConfig.folderSettings.pendingPath;
            }
        }
    });

    async function saveGlobalConfig() {
        try {
            const res = await fetch('/api/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(globalConfig)
            });
            if (!res.ok) throw new Error("Error guardando config.");
            return true;
        } catch (e) {
            console.error("Error al guardar la configuración: ", e);
            showNotification("No se pudo guardar la configuración en el servidor.", "error");
            return false;
        }
    }

    // 8. Generar y Sincronizar ZPL de Diseñador
    designer.onTemplateChange((tpl) => {
        if (!globalConfig) return;
        
        // Guardar cambios del canvas en memoria local de la config
        const activeName = globalConfig.activeTemplate;
        globalConfig.templates[activeName] = tpl;
        
        // Generar ZPL de manera robusta
        const vars = window.mockVariables || {
            "SD": "SECTOR LOGÍSTICA / EMBARQUE",
            "codigo_producto": "PRD-99210-AB",
            "fecha_hora": "2026-05-29 17:00",
            "descripcion": "PLANCHAS ACERO 2x1.5M 1/8",
            "qr": "https://empresa.com/tracking/PRD-99210-AB"
        };
        const zpl = generateZpl(tpl, vars);
        document.getElementById('zpl-code-output').innerText = zpl;
    });

    function generateZpl(template, variables) {
        let zpl = "^XA\n";
        
        // Opcional: ajustar coordenadas iniciales según la plantilla
        template.elements.forEach(el => {
            let content = el.content || "";
            if (content) {
                for (const [key, value] of Object.entries(variables)) {
                    content = content.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g'), value);
                }
            }
            
            let x = parseInt(el.x) || 0;
            let y = parseInt(el.y) || 0;
            let rot = "N";
            if (el.rotation === 90) rot = "R";
            else if (el.rotation === 180) rot = "I";
            else if (el.rotation === 270) rot = "B";
            
            switch (el.type) {
                case 'text':
                    let fontSize = parseInt(el.fontSize) || 20;
                    let w = fontSize;
                    if (el.bold) w = Math.round(fontSize * 1.1);
                    zpl += `^FO${x},${y}^A0${rot},${fontSize},${w}^FD${content}^FS\n`;
                    break;
                case 'barcode':
                    let h = parseInt(el.height) || 60;
                    let widthThickness = parseInt(el.width) || 2;
                    zpl += `^FO${x},${y}^BY${widthThickness}^BC${rot},${h},Y,N,N^FD${content}^FS\n`;
                    break;
                case 'qr':
                    let size = parseInt(el.size) || 5;
                    zpl += `^FO${x},${y}^BQN,${rot},${size}^FDQA,${content}^FS\n`;
                    break;
                case 'rectangle':
                    zpl += `^FO${x},${y}^GB${parseInt(el.w)},${parseInt(el.h)},${parseInt(el.border)},B,0^FS\n`;
                    break;
                case 'line':
                    let lw = parseInt(el.w) || 1;
                    let lh = parseInt(el.h) || 1;
                    zpl += `^FO${x},${y}^GB${lw},${lh},${parseInt(el.border)},B,0^FS\n`;
                    break;
            }
        });
        
        zpl += "^XZ";
        return zpl;
    }

    // Copiar ZPL al portapapeles
    document.getElementById('btn-copy-zpl').addEventListener('click', () => {
        const zpl = document.getElementById('zpl-code-output').innerText;
        navigator.clipboard.writeText(zpl).then(() => {
            showNotification("ZPL copiado al portapapeles.", "success");
        });
    });

    // Guardar plantilla en el Servidor
    document.getElementById('btn-save-template').addEventListener('click', async () => {
        await saveGlobalConfig();
        showNotification("Plantilla de etiqueta guardada correctamente.", "success");
    });

    // Enviar impresión manual de prueba
    document.getElementById('btn-print-mock').addEventListener('click', async () => {
        const zpl = document.getElementById('zpl-code-output').innerText;
        
        showNotification("Enviando etiqueta de prueba a la Zebra...", "info");
        try {
            const res = await fetch('/api/print-test', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                body: zpl
            });
            const data = await res.json();
            if (data.success) {
                showNotification("¡Impresión de prueba completada exitosamente!", "success");
            } else {
                showNotification("Error al imprimir: " + data.error, "error");
            }
        } catch (e) {
            showNotification("No se pudo conectar con el servidor backend.", "error");
        }
    });

    // 9. Vista Previa de Alta Fidelidad mediante API de Labelary
    async function renderLabelaryPreview() {
        const img = document.getElementById('labelary-preview-img');
        const loader = document.getElementById('labelary-loader');
        const placeholder = document.getElementById('labelary-placeholder');
        
        img.style.display = 'none';
        placeholder.style.display = 'none';
        loader.style.display = 'block';
        
        const zpl = document.getElementById('zpl-code-output').innerText;
        const dpi = globalConfig.printerSettings.dpi || 203;
        const wMm = globalConfig.printerSettings.labelWidthMm || 100;
        const hMm = globalConfig.printerSettings.labelHeightMm || 76;
        
        // Conversión a pulgadas para la URL de Labelary
        const wInches = (wMm / 25.4).toFixed(2);
        const hInches = (hMm / 25.4).toFixed(2);
        
        // Conversión de DPI a DPMM (puntos por milímetro) requerida por la API de Labelary
        let dpmm = "8dpmm";
        if (parseInt(dpi) === 300) {
            dpmm = "12dpmm";
        } else if (parseInt(dpi) === 600) {
            dpmm = "24dpmm";
        }
        
        const labelaryUrl = `http://api.labelary.com/v1/printers/${dpmm}/labels/${wInches}x${hInches}/0/`;
        
        try {
            const res = await fetch(labelaryUrl, {
                method: 'POST',
                headers: { 
                    'Accept': 'image/png',
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: zpl
            });
            
            if (res.ok) {
                const blob = await res.blob();
                img.src = URL.createObjectURL(blob);
                img.style.display = 'block';
                loader.style.display = 'none';
            } else {
                throw new Error("Labelary devolvió código de error: " + res.status);
            }
        } catch (e) {
            loader.style.display = 'none';
            placeholder.style.display = 'block';
            placeholder.innerHTML = `
                <span class="material-icons-round" style="color:var(--accent-red)">cloud_off</span>
                <p>No se pudo cargar la vista previa en línea (requiere conexión a Internet para emular a Zebra).<br><small style="color:var(--text-dim)">${e.message}</small></p>
            `;
        }
    }

    // 10. Gestión del Listado de Plantillas en Dropdown
    function populateTemplateDropdown() {
        const select = document.getElementById('select-template');
        select.innerHTML = "";
        
        for (const [key, tpl] of Object.entries(globalConfig.templates)) {
            const opt = document.createElement('option');
            opt.value = key;
            opt.innerText = tpl.name || key;
            select.appendChild(opt);
        }
        
        select.value = globalConfig.activeTemplate;
        
        // Listener para cambiar plantilla activa
        select.addEventListener('change', (e) => {
            globalConfig.activeTemplate = e.target.value;
            const activeTemplate = globalConfig.templates[globalConfig.activeTemplate];
            designer.setTemplate(activeTemplate);
        });
    }

    // 10.1 Gestión del Dropdown de Prefijos y Simulador en el Diseñador Visual
    function populateDesignerPrefixDropdown() {
        const select = document.getElementById('des-sim-prefix');
        if (!select) return;
        select.innerHTML = "";
        
        const prefixes = Object.keys(globalConfig.rules);
        prefixes.forEach(prefix => {
            const opt = document.createElement('option');
            opt.value = prefix;
            opt.innerText = prefix;
            select.appendChild(opt);
        });
    }

    // Vinculación del evento del simulador del diseñador
    document.getElementById('btn-des-simulate').addEventListener('click', async () => {
        const prefix = document.getElementById('des-sim-prefix').value;
        const text = document.getElementById('des-sim-input').value;
        
        if (!text.trim()) {
            showNotification("Pega el contenido de tu TXT de prueba primero.", "error");
            return;
        }
        
        showNotification("Procesando y aplicando datos del TXT...", "info");
        try {
            const res = await fetch('/api/test-parse', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    prefix: prefix,
                    content: text
                })
            });
            
            const data = await res.json();
            if (data.success) {
                // Actualizar variables globales en window.mockVariables
                window.mockVariables = data.variables;
                
                // Forzar redibujo y actualización de ZPL y vista previa
                designer.draw();
                designer.triggerChange();
                
                // Si la pestaña activa es la de Labelary, recargarla
                const activeSubTab = document.querySelector('.b-tab.active').getAttribute('data-subtab');
                if (activeSubTab === 'subtab-labelary') {
                    renderLabelaryPreview();
                }
                
                showNotification("¡Datos aplicados con éxito al Diseñador Visual!", "success");
            } else {
                showNotification("Error de parseo en el servidor: " + data.error, "error");
            }
        } catch (e) {
            showNotification("Error de conexión al procesar los datos.", "error");
        }
    });

    // 11. Gestión de Reglas de Mapeo
    function populatePrefixesList() {
        const ul = document.getElementById('prefix-list-ul');
        ul.innerHTML = "";
        
        const prefixes = Object.keys(globalConfig.rules);
        prefixes.forEach(prefix => {
            const li = document.createElement('li');
            li.className = `prefix-item ${prefix === currentRulePrefix ? 'active' : ''}`;
            const count = Object.keys(globalConfig.rules[prefix] || {}).length;
            li.innerHTML = `<span>${prefix}</span> <span class="count">${count} vars</span>`;
            li.addEventListener('click', () => {
                currentRulePrefix = prefix;
                populatePrefixesList();
                loadPrefixRules();
            });
            ul.appendChild(li);
        });
        
        loadPrefixRules();
        populateDesignerPrefixDropdown();
    }

    // Abrir Modal para crear prefijo
    document.getElementById('btn-add-prefix').addEventListener('click', () => {
        document.getElementById('prefix-dialog').style.display = 'flex';
        document.getElementById('new-prefix-input').value = "";
        document.getElementById('new-prefix-input').focus();
    });

    document.getElementById('btn-dialog-cancel').addEventListener('click', () => {
        document.getElementById('prefix-dialog').style.display = 'none';
    });

    document.getElementById('btn-dialog-add').addEventListener('click', () => {
        const input = document.getElementById('new-prefix-input');
        const val = input.value.trim().toUpperCase();
        
        if (val.length !== 3) {
            showNotification("El prefijo debe tener exactamente 3 letras.", "error");
            return;
        }
        
        if (globalConfig.rules[val]) {
            showNotification("Este prefijo ya está configurado.", "error");
            return;
        }
        
        // Inicializar reglas por defecto del nuevo prefijo dinámicamente basadas en las variables existentes
        globalConfig.rules[val] = {};
        const existingVars = Object.keys(globalConfig.rules.PRD || {});
        existingVars.forEach((vName, idx) => {
            globalConfig.rules[val][vName] = { 
                "type": "line", 
                "line": idx + 1, 
                "regex": "", 
                "delimiter": "", 
                "index": 0 
            };
        });
        
        currentRulePrefix = val;
        document.getElementById('prefix-dialog').style.display = 'none';
        
        populatePrefixesList();
        saveGlobalConfig();
        showNotification("Prefijo " + val + " agregado con éxito.", "success");
    });

    // Eliminar prefijo actual
    document.getElementById('btn-delete-prefix').addEventListener('click', () => {
        if (currentRulePrefix === 'PRD') {
            showNotification("El prefijo estándar 'PRD' no puede ser eliminado.", "error");
            return;
        }
        
        if (confirm(`¿Está seguro de que desea eliminar permanentemente todas las reglas del prefijo ${currentRulePrefix}?`)) {
            delete globalConfig.rules[currentRulePrefix];
            currentRulePrefix = "PRD";
            populatePrefixesList();
            saveGlobalConfig();
            showNotification("Prefijo eliminado.", "success");
        }
    });

    // Duplicar prefijo actual
    document.getElementById('btn-duplicate-prefix').addEventListener('click', () => {
        document.getElementById('source-prefix-label').innerText = currentRulePrefix;
        document.getElementById('new-duplicate-prefix-input').value = "";
        document.getElementById('duplicate-prefix-dialog').style.display = 'flex';
        document.getElementById('new-duplicate-prefix-input').focus();
    });

    document.getElementById('btn-dup-dialog-cancel').addEventListener('click', () => {
        document.getElementById('duplicate-prefix-dialog').style.display = 'none';
    });

    document.getElementById('btn-dup-dialog-copy').addEventListener('click', () => {
        const input = document.getElementById('new-duplicate-prefix-input');
        const val = input.value.trim().toUpperCase();
        
        if (val.length !== 3) {
            showNotification("El prefijo debe tener exactamente 3 letras.", "error");
            return;
        }
        
        if (globalConfig.rules[val]) {
            showNotification("Este prefijo ya está configurado.", "error");
            return;
        }
        
        // Clonar profundamente las reglas del prefijo actual
        globalConfig.rules[val] = JSON.parse(JSON.stringify(globalConfig.rules[currentRulePrefix]));
        
        currentRulePrefix = val;
        document.getElementById('duplicate-prefix-dialog').style.display = 'none';
        
        populatePrefixesList();
        saveGlobalConfig();
        showNotification(`Prefijo ${val} creado duplicando las reglas de ${document.getElementById('source-prefix-label').innerText} con éxito.`, "success");
    });

    // Renderizar las reglas del prefijo seleccionado en la tabla editora dinámicamente
    function loadPrefixRules() {
        document.getElementById('current-prefix-label').innerText = currentRulePrefix;
        const prefixRules = globalConfig.rules[currentRulePrefix];
        if (!prefixRules) return;
        
        const tbody = document.getElementById('rules-tbody');
        if (!tbody) return;
        tbody.innerHTML = "";
        
        for (const [varName, rule] of Object.entries(prefixRules)) {
            const tr = document.createElement('tr');
            tr.setAttribute('data-var', varName);
            
            const isProtected = ['SD', 'codigo_producto', 'fecha_hora', 'descripcion', 'qr'].indexOf(varName) !== -1;
            
            tr.innerHTML = `
                <td class="var-name">
                    <code style="font-weight:700;">${varName}</code>
                    ${!isProtected ? `<button type="button" class="btn btn-danger btn-xs btn-delete-var" data-var="${varName}" style="margin-left: 8px; padding: 2px 6px; font-size: 9px;" title="Eliminar Variable"><span class="material-icons-round" style="font-size: 11px;">delete</span></button>` : ''}
                </td>
                <td>
                    <select class="form-input rule-method-select" data-var="${varName}">
                        <option value="line">Línea del TXT Exacta</option>
                        <option value="key_value">Buscar Prefijo (Clave: Valor)</option>
                        <option value="regex">Expresión Regular (Avanzado)</option>
                        <option value="delimiter">Dividir por Delimitador</option>
                        <option value="substring">Posición Fija (Substring)</option>
                    </select>
                </td>
                <td class="rule-params-td" data-var="${varName}">
                    <!-- Parámetros del método -->
                </td>
            `;
            
            tbody.appendChild(tr);
            
            const select = tr.querySelector('.rule-method-select');
            select.value = rule.type;
            
            const paramsTd = tr.querySelector('.rule-params-td');
            renderRuleParamsInputs(paramsTd, varName, rule);
            
            select.onchange = (e) => {
                rule.type = e.target.value;
                renderRuleParamsInputs(paramsTd, varName, rule);
            };
            
            if (!isProtected) {
                tr.querySelector('.btn-delete-var').addEventListener('click', () => {
                    deleteCustomVariable(varName);
                });
            }
        }
    }

    // Modal para agregar nueva variable personalizada
    document.getElementById('btn-add-variable').addEventListener('click', () => {
        document.getElementById('variable-dialog').style.display = 'flex';
        document.getElementById('new-var-input').value = "";
        document.getElementById('new-var-input').focus();
    });

    document.getElementById('btn-var-dialog-cancel').addEventListener('click', () => {
        document.getElementById('variable-dialog').style.display = 'none';
    });

    document.getElementById('btn-var-dialog-add').addEventListener('click', () => {
        const input = document.getElementById('new-var-input');
        const val = input.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
        
        if (!val) {
            showNotification("El nombre de la variable no puede estar vacío.", "error");
            return;
        }
        
        const refPrefix = currentRulePrefix || "PRD";
        if (globalConfig.rules[refPrefix][val] !== undefined) {
            showNotification("Esta variable ya está configurada.", "error");
            return;
        }
        
        // Inicializar la regla por defecto en todos los prefijos
        for (const prefix of Object.keys(globalConfig.rules)) {
            globalConfig.rules[prefix][val] = { 
                "type": "line", 
                "line": 1, 
                "regex": "", 
                "delimiter": "", 
                "index": 0 
            };
        }
        
        document.getElementById('variable-dialog').style.display = 'none';
        
        // Actualizar variables y vistas
        updateMockVariables();
        loadPrefixRules();
        populateDesignerVariables();
        
        // Guardar en config.json
        saveGlobalConfig();
        
        showNotification("Variable '" + val + "' agregada con éxito.", "success");
    });

    // Eliminar variable personalizada
    function deleteCustomVariable(varName) {
        if (confirm(`¿Está seguro de que desea eliminar permanentemente la variable '${varName}' de todas las reglas y del diseñador?`)) {
            for (const prefix of Object.keys(globalConfig.rules)) {
                delete globalConfig.rules[prefix][varName];
            }
            
            if (window.mockVariables && window.mockVariables[varName] !== undefined) {
                delete window.mockVariables[varName];
            }
            
            // Guardar en config.json
            saveGlobalConfig();
            
            // Recargar vistas
            loadPrefixRules();
            populateDesignerVariables();
            
            showNotification("Variable '" + varName + "' eliminada.", "success");
        }
    }

    // Inicializar y sincronizar mockVariables con las variables de la config
    function updateMockVariables() {
        if (!globalConfig) return;
        const refPrefix = currentRulePrefix || "PRD";
        const variables = Object.keys(globalConfig.rules[refPrefix] || globalConfig.rules.PRD || {});
        
        if (!window.mockVariables) {
            window.mockVariables = {};
        }
        
        const defaults = {
            "SD": "SECTOR LOGÍSTICA / EMBARQUE",
            "codigo_producto": "PRD-99210-AB",
            "fecha_hora": "2026-05-29 17:00",
            "descripcion": "PLANCHAS ACERO 2x1.5M 1/8",
            "qr": "https://empresa.com/tracking/PRD-99210-AB"
        };
        
        variables.forEach(vName => {
            if (window.mockVariables[vName] === undefined) {
                if (defaults[vName] !== undefined) {
                    window.mockVariables[vName] = defaults[vName];
                } else {
                    window.mockVariables[vName] = `[${vName.toUpperCase()}]`;
                }
            }
        });
    }

    // Cargar y enlazar dinámicamente las variables dinámicas en el sidebar del diseñador
    function populateDesignerVariables() {
        const ul = document.getElementById('designer-vars-ul');
        if (!ul) return;
        ul.innerHTML = "";
        
        const refPrefix = currentRulePrefix || "PRD";
        const variables = Object.keys(globalConfig.rules[refPrefix] || globalConfig.rules.PRD || {});
        
        variables.forEach(vName => {
            const li = document.createElement('li');
            li.className = "var-badge";
            li.setAttribute('data-var', `{{${vName}}}`);
            
            let desc = "Personalizada";
            if (vName === 'SD') desc = "Sector/Dep";
            else if (vName === 'codigo_producto') desc = "Código Prod";
            else if (vName === 'fecha_hora') desc = "Fecha/Hora";
            else if (vName === 'descripcion') desc = "Descripción";
            else if (vName === 'qr') desc = "Valor QR";
            
            li.innerHTML = `{{${vName}}} <span class="desc">${desc}</span>`;
            
            li.addEventListener('click', () => {
                const contentInput = document.getElementById('prop-content');
                if (document.getElementById('properties-form').style.display !== 'none' && contentInput) {
                    const start = contentInput.selectionStart;
                    const end = contentInput.selectionEnd;
                    const text = contentInput.value;
                    const before = text.substring(0, start);
                    const after  = text.substring(end, text.length);
                    
                    contentInput.value = before + `{{${vName}}}` + after;
                    contentInput.focus();
                    designer.applySidebarChanges();
                } else {
                    navigator.clipboard.writeText(`{{${vName}}}`).then(() => {
                        const originalText = li.innerHTML;
                        li.innerHTML = "¡Copiado!";
                        li.style.borderColor = "var(--accent-green)";
                        setTimeout(() => {
                            li.innerHTML = originalText;
                            li.style.borderColor = "var(--glass-border)";
                        }, 1200);
                    });
                }
            });
            
            ul.appendChild(li);
        });
        
        // Sincronizar el ayudante del archivo de salida si existe
        if (typeof populateOutputVarsHelper === 'function') {
            populateOutputVarsHelper();
        }
    }

    // Renderizar inputs de parámetros dinámicamente según el método de extracción
    function renderRuleParamsInputs(td, varName, rule) {
        td.innerHTML = "";
        
        if (rule.type === 'line') {
            if (rule.line === undefined) rule.line = 1;
            td.innerHTML = `
                <div class="param-group">
                    <label>Línea:</label>
                    <input type="number" class="param-input-sm width-xs p-line" min="1" value="${rule.line}">
                </div>
            `;
            td.querySelector('.p-line').addEventListener('input', (e) => {
                rule.line = parseInt(e.target.value) || 1;
            });
        } 
        else if (rule.type === 'key_value') {
            if (rule.regex === undefined) rule.regex = "";
            td.innerHTML = `
                <div class="param-group">
                    <label>Prefijo/Clave:</label>
                    <input type="text" class="param-input-sm width-sm p-regex" placeholder="Ej. COD:" value="${rule.regex}">
                </div>
            `;
            td.querySelector('.p-regex').addEventListener('input', (e) => {
                rule.regex = e.target.value;
            });
        }
        else if (rule.type === 'regex') {
            if (rule.regex === undefined) rule.regex = "";
            td.innerHTML = `
                <div class="param-group">
                    <label>Expresión Regular:</label>
                    <input type="text" class="param-input-sm p-regex" placeholder="Ej. Código: (\\w+)" value="${rule.regex}">
                </div>
            `;
            td.querySelector('.p-regex').addEventListener('input', (e) => {
                rule.regex = e.target.value;
            });
        }
        else if (rule.type === 'delimiter') {
            if (rule.line === undefined) rule.line = 1;
            if (rule.delimiter === undefined) rule.delimiter = "\\t";
            if (rule.index === undefined) rule.index = 0;
            td.innerHTML = `
                <div class="param-group">
                    <label>Línea:</label>
                    <input type="number" class="param-input-sm width-xs p-line" min="1" value="${rule.line}">
                    <label>Separador:</label>
                    <input type="text" class="param-input-sm width-xs p-delim" placeholder="Ej. ; o \\t" value="${rule.delimiter}">
                    <label>Índice:</label>
                    <input type="text" class="param-input-sm width-sm p-idx" placeholder="Ej. 2 o 0,1" value="${rule.index}">
                </div>
            `;
            td.querySelector('.p-line').addEventListener('input', (e) => {
                rule.line = parseInt(e.target.value) || 1;
            });
            td.querySelector('.p-delim').addEventListener('input', (e) => {
                rule.delimiter = e.target.value;
            });
            td.querySelector('.p-idx').addEventListener('input', (e) => {
                rule.index = e.target.value;
            });
        }
        else if (rule.type === 'substring') {
            if (rule.line === undefined) rule.line = 1;
            if (rule.start === undefined) rule.start = 0;
            if (rule.length === undefined) rule.length = 10;
            td.innerHTML = `
                <div class="param-group">
                    <label>Línea:</label>
                    <input type="number" class="param-input-sm width-xs p-line" min="1" value="${rule.line}">
                    <label>Inicio:</label>
                    <input type="number" class="param-input-sm width-xs p-start" min="0" value="${rule.start}">
                    <label>Largo:</label>
                    <input type="number" class="param-input-sm width-xs p-len" min="1" value="${rule.length}">
                </div>
            `;
            td.querySelector('.p-line').addEventListener('input', (e) => {
                rule.line = parseInt(e.target.value) || 1;
            });
            td.querySelector('.p-start').addEventListener('input', (e) => {
                rule.start = parseInt(e.target.value) || 0;
            });
            td.querySelector('.p-len').addEventListener('input', (e) => {
                rule.length = parseInt(e.target.value) || 10;
            });
        }
    }


    // Guardar reglas editadas en el Servidor
    document.getElementById('btn-save-rules').addEventListener('click', async () => {
        await saveGlobalConfig();
        showNotification("Reglas de extracción guardadas con éxito.", "success");
    });

    // 12. Simulador de Mapeo en Tiempo Real
    document.getElementById('btn-simulate-parse').addEventListener('click', async () => {
        const text = document.getElementById('sim-input').value;
        
        if (!text.trim()) {
            showNotification("Escriba un texto de prueba primero.", "error");
            return;
        }
        
        try {
            const res = await fetch('/api/test-parse', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    prefix: currentRulePrefix,
                    content: text
                })
            });
            
            const data = await res.json();
            if (data.success) {
                const grid = document.getElementById('sim-results-grid');
                grid.innerHTML = "";
                for (const [key, val] of Object.entries(data.variables)) {
                    const row = document.createElement('div');
                    row.className = 'r-row';
                    row.innerHTML = `<strong>${key}:</strong> <span>${val || '(Vacío)'}</span>`;
                    grid.appendChild(row);
                }
                
                document.getElementById('sim-results').style.display = 'block';
                showNotification("Parseo completado en el simulador.", "success");
            }
        } catch (e) {
            showNotification("Error de conexión al simular el parseo.", "error");
        }
    });

    // 13. Cargar logs e historial de impresión
    async function loadLogs() {
        const tableBody = document.querySelector('#logs-table tbody');
        
        try {
            const res = await fetch('/api/logs');
            if (!res.ok) throw new Error();
            const logs = await res.json();
            
            tableBody.innerHTML = "";
            
            if (logs.length === 0) {
                tableBody.innerHTML = `
                    <tr>
                        <td colspan="6" class="td-empty">No hay registros de impresión. Coloque archivos .txt en la carpeta <code>pending</code> para iniciar.</td>
                    </tr>
                `;
                document.getElementById('stat-processed-count').innerText = 0;
                document.getElementById('stat-error-count').innerText = 0;
                return;
            }
            
            let successCount = 0;
            let errorCount = 0;
            
            logs.forEach(log => {
                if (log.status === 'Success') successCount++;
                else errorCount++;
                
                const tr = document.createElement('tr');
                
                // Formatear las variables para mostrarlas bonitas
                let varsHtml = '<div class="vars-tags">';
                for (const [key, val] of Object.entries(log.variables)) {
                    varsHtml += `<span class="v-tag"><strong>${key}:</strong> ${val || '-'}</span>`;
                }
                varsHtml += '</div>';
                
                const statusClass = log.status === 'Success' ? 'success' : 'error';
                const statusLabel = log.status === 'Success' ? 'Impreso' : 'Error';
                
                tr.innerHTML = `
                    <td>${log.timestamp}</td>
                    <td><code>${log.filename}</code></td>
                    <td><span class="badge-prefix">${log.prefix}</span></td>
                    <td>${varsHtml}</td>
                    <td>
                        <span class="status-badge ${statusClass}">${statusLabel}</span>
                        ${log.error ? `<span class="error-msg" title="${log.error}">(${log.error.substring(0, 20)}...)</span>` : ''}
                    </td>
                    <td>
                        <button class="btn btn-secondary btn-xs btn-icon btn-reprint" 
                            data-filename="${log.filename}" 
                            data-prefix="${log.prefix}" 
                            data-zpl="${encodeURIComponent(log.zpl)}" 
                            data-variables='${JSON.stringify(log.variables)}'>
                            <span class="material-icons-round">print</span> Reimprimir
                        </button>
                    </td>
                `;
                tableBody.appendChild(tr);
            });
            
            document.getElementById('stat-processed-count').innerText = successCount;
            document.getElementById('stat-error-count').innerText = errorCount;
            
            // Vincular los botones de reimpresión recién creados
            document.querySelectorAll('.btn-reprint').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const filename = btn.getAttribute('data-filename');
                    const prefix = btn.getAttribute('data-prefix');
                    const zpl = decodeURIComponent(btn.getAttribute('data-zpl'));
                    const variables = JSON.parse(btn.getAttribute('data-variables'));
                    
                    showNotification(`Reenviando etiqueta de ${filename}...`, "info");
                    
                    try {
                        const response = await fetch('/api/manual-print-file', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ filename, prefix, zpl, variables })
                        });
                        const resData = await response.json();
                        if (resData.success) {
                            showNotification("Re-impresión completada con éxito.", "success");
                            loadLogs();
                        } else {
                            showNotification("Error de impresión: " + resData.error, "error");
                        }
                    } catch (err) {
                        showNotification("Fallo de red al solicitar reimpresión.", "error");
                    }
                });
            });
            
        } catch (e) {
            console.error("Error al cargar los logs: ", e);
        }
    }
    
    document.getElementById('btn-refresh-logs').addEventListener('click', loadLogs);

    // 14. Diagnóstico de la Impresora
    async function checkPrinterStatus() {
        try {
            const res = await fetch('/api/printer-status');
            const data = await res.json();
            
            isPrinterOnline = data.online;
            
            elPrinterIndicator.className = `status-indicator ${data.online ? 'online' : 'offline'}`;
            elPrinterIndicatorText.innerText = data.online ? 'ONLINE' : 'OFFLINE';
            elPrinterIndicatorDetails.innerText = data.target;
            
            return data;
        } catch (e) {
            elPrinterIndicator.className = `status-indicator offline`;
            elPrinterIndicatorText.innerText = 'DESCONECTADO';
            elPrinterIndicatorDetails.innerText = 'Backend apagado';
            return { online: false, target: 'http://localhost:9999/' };
        }
    }

    document.getElementById('btn-test-printer-conn').addEventListener('click', async () => {
        const diagRes = document.getElementById('diag-res');
        diagRes.style.display = 'none';
        
        showNotification("Probando conectividad física...", "info");
        const status = await checkPrinterStatus();
        
        diagRes.className = `diagnostics-result ${status.online ? 'online' : 'offline'}`;
        
        if (status.online) {
            diagRes.innerHTML = `
                <span class="material-icons-round">check_circle</span>
                <span>¡Conexión establecida con éxito! Dispositivo detectable en: ${status.target} (${status.mode.toUpperCase()})</span>
            `;
        } else {
            diagRes.innerHTML = `
                <span class="material-icons-round">error</span>
                <span>ERROR: No se detecta respuesta de la impresora en ${status.target}. Verifique la conexión, energía y cableado.</span>
            `;
        }
        diagRes.style.display = 'flex';
    });

    // 15. Notificaciones Popups
    function showNotification(message, type = "success") {
        // Crear elemento de notificación dinámico
        const toast = document.createElement('div');
        toast.className = `toast-notification ${type}`;
        
        let icon = "info";
        if (type === 'success') icon = "check_circle";
        else if (type === 'error') icon = "warning";
        else if (type === 'info') icon = "info";
        
        toast.innerHTML = `
            <span class="material-icons-round">${icon}</span>
            <span>${message}</span>
        `;
        
        // Agregar al body
        document.body.appendChild(toast);
        
        // Animación suave de entrada
        setTimeout(() => toast.classList.add('show'), 10);
        
        // Autodestrucción
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 350);
        }, 4000);
    }
    
    // Inyección de estilos CSS para notificaciones popup (Tostadas) en el documento
    const styleSheet = document.createElement("style");
    styleSheet.innerText = `
        .toast-notification {
            position: fixed;
            bottom: 30px;
            right: 30px;
            background: rgba(16, 22, 40, 0.9);
            border: 1px solid rgba(255, 255, 255, 0.1);
            color: #fff;
            padding: 14px 22px;
            border-radius: 12px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            gap: 12px;
            font-size: 14px;
            font-weight: 500;
            z-index: 9999;
            backdrop-filter: blur(10px);
            transform: translateY(100px);
            opacity: 0;
            transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .toast-notification.show {
            transform: translateY(0);
            opacity: 1;
        }
        .toast-notification span.material-icons-round {
            font-size: 22px;
        }
        .toast-notification.success { border-left: 4px solid var(--accent-green); }
        .toast-notification.success span { color: var(--accent-green); }
        .toast-notification.error { border-left: 4px solid var(--accent-red); }
        .toast-notification.error span { color: var(--accent-red); }
        .toast-notification.info { border-left: 4px solid var(--accent-cyan); }
        .toast-notification.info span { color: var(--accent-cyan); }
        
        /* Estilos menores de logs */
        .vars-tags { display: flex; flex-wrap: wrap; gap: 6px; }
        .v-tag {
            background: rgba(0,0,0,0.25);
            border: 1px solid rgba(255,255,255,0.05);
            border-radius: 4px;
            padding: 2px 6px;
            font-size: 11px;
            color: var(--text-primary);
        }
        .v-tag strong { color: var(--text-muted); font-family: 'JetBrains Mono', monospace; font-size: 10px; margin-right: 4px; }
        .badge-prefix {
            background: rgba(0, 242, 254, 0.08);
            border: 1px solid rgba(0, 242, 254, 0.2);
            color: var(--accent-cyan);
            padding: 3px 8px;
            border-radius: 4px;
            font-size: 12px;
            font-weight: 600;
        }
        .error-msg { font-size: 11px; color: var(--accent-red); margin-left: 4px; font-style: italic; cursor: help; }
    `;
    document.head.appendChild(styleSheet);

    // 15.2 Configuración y Enlace de Generación de TXT de Salida (Resultados)
    function initOutputFileSettings() {
        if (!globalConfig) return;
        
        // Crear sección si no existe (defensivo)
        if (!globalConfig.outputFileSettings) {
            globalConfig.outputFileSettings = {
                enabled: false,
                destinationPath: "results",
                fileNameTemplate: "resultado_{{codigo_producto}}.txt",
                contentTemplate: "FECHA: {{fecha_hora}}\nCODIGO: {{codigo_producto}}\nSD: {{SD}}\nDESCRIPCION: {{descripcion}}"
            };
        }
        
        const settings = globalConfig.outputFileSettings;
        
        // Sincronizar inputs
        const chkEnabled = document.getElementById('set-out-enabled');
        const txtDir = document.getElementById('set-out-dir');
        const txtFilename = document.getElementById('set-out-filename');
        const txtContent = document.getElementById('set-out-content');
        const fieldsDiv = document.getElementById('output-settings-fields');
        
        if (!chkEnabled || !txtDir || !txtFilename || !txtContent || !fieldsDiv) return;
        
        chkEnabled.checked = settings.enabled;
        txtDir.value = settings.destinationPath || "results";
        txtFilename.value = settings.fileNameTemplate || "resultado_{{codigo_producto}}.txt";
        txtContent.value = settings.contentTemplate || "";
        
        // Toggle campos visibles
        fieldsDiv.style.display = settings.enabled ? 'flex' : 'none';
        
        // Listener toggle checkbox
        chkEnabled.onchange = (e) => {
            fieldsDiv.style.display = e.target.checked ? 'flex' : 'none';
        };
        
        // Renderizar las variables de ayuda sugeridas
        populateOutputVarsHelper();
        
        // Manejar el submit del formulario de salida
        const form = document.getElementById('form-output-settings');
        if (form) {
            form.onsubmit = async (e) => {
                e.preventDefault();
                
                settings.enabled = chkEnabled.checked;
                settings.destinationPath = txtDir.value.trim();
                settings.fileNameTemplate = txtFilename.value.trim();
                settings.contentTemplate = txtContent.value;
                
                showNotification("Guardando configuración de archivo de salida...", "info");
                const success = await saveGlobalConfig();
                if (success) {
                    showNotification("Configuración de archivo de salida guardada exitosamente.", "success");
                }
            };
        }
    }
    
    // Rellenar las variables del ayudante de salida
    function populateOutputVarsHelper() {
        const container = document.getElementById('output-vars-helper-container');
        if (!container) return;
        container.innerHTML = "";
        
        if (!globalConfig) return;
        const refPrefix = currentRulePrefix || "PRD";
        const variables = Object.keys(globalConfig.rules[refPrefix] || globalConfig.rules.PRD || {});
        
        variables.forEach(vName => {
            const badge = document.createElement('span');
            badge.className = "var-badge";
            badge.style.padding = "3px 8px";
            badge.style.fontSize = "11px";
            badge.style.cursor = "pointer";
            badge.style.borderRadius = "4px";
            badge.innerText = `{{${vName}}}`;
            badge.title = "Haga clic para insertar";
            
            badge.addEventListener('click', () => {
                const textarea = document.getElementById('set-out-content');
                if (!textarea) return;
                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;
                const text = textarea.value;
                
                textarea.value = text.substring(0, start) + `{{${vName}}}` + text.substring(end);
                textarea.focus();
                
                // Colocar cursor justo después de la variable insertada
                const newPos = start + `{{${vName}}}`.length;
                textarea.setSelectionRange(newPos, newPos);
            });
            container.appendChild(badge);
        });
    }

    // 16. Ciclo de monitoreo automático de estado y logs (Cada 8 segundos)
    setInterval(() => {
        checkPrinterStatus();
        // Solo refrescar logs si el usuario está en el dashboard para optimizar tráfico local
        const activeTab = document.querySelector('.nav-btn.active').getAttribute('data-tab');
        if (activeTab === 'tab-dashboard') {
            loadLogs();
        }
    }, 8000);

    // Cargar todo al inicio
    loadConfig();
    loadLogs();
});
